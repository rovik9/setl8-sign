#![forbid(unsafe_code)]

use anyhow::{anyhow, ensure, Result};
use base64::{engine::general_purpose::STANDARD, Engine};
use ed25519_dalek::{Signature, VerifyingKey};
use serde::Deserialize;
use serde_json::{json, Value};
use setl8_common::{digest, BatchKind, JournalWork, TxFormat};
use setl8_publisher::SignRequest;
use setl8_sdk::generated::{INTERFACE_ID, LEV_PROGRAM_ID, VAULT_PROGRAM_ID};
use setl8_sdk::journal::{self, FailReason, FeeKind, JournalBatch, JournalEvent, NativeSha256};
use setl8_sdk::transaction::LookupTableInput;
use setl8_sdk::{DevelopmentConfig, JournalInstructionAccounts, Pubkey};
use std::io::{self, Read};

const MAX_INPUT: usize = 16_384;
const MAX_OUTPUT: usize = 65_536;

#[derive(Debug, Deserialize)]
#[serde(tag = "action", rename_all = "snake_case", deny_unknown_fields)]
enum Input {
    Produce {
        version: String,
        evaluator_hex: String,
        case_id: u8,
        format: String,
        kind: String,
        reason: Option<u8>,
        priority_micro_lamports: Option<String>,
    },
    Verify {
        version: String,
        original_message_base64: String,
        original_message_sha256: String,
        returned_message_sha256: String,
        evaluator_hex: String,
        signature_hex: String,
    },
}

fn fixed_hex<const SIZE: usize>(value: &str) -> Result<[u8; SIZE]> {
    ensure!(
        value.len() == SIZE * 2
            && value
                .bytes()
                .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte)),
        "invalid hex"
    );
    hex::decode(value)?
        .try_into()
        .map_err(|_| anyhow!("invalid hex width"))
}

fn decimal(value: &str) -> Result<u64> {
    let result: u64 = value.parse()?;
    ensure!(result.to_string() == value, "noncanonical decimal");
    Ok(result)
}

fn produce(
    evaluator_hex: &str,
    case_id: u8,
    format: &str,
    kind: &str,
    reason: Option<u8>,
    priority_micro_lamports: Option<String>,
) -> Result<Value> {
    ensure!((1..=32).contains(&case_id), "case bound");
    ensure!(matches!(format, "legacy" | "v0"), "format");
    let evaluator = Pubkey::new_from_array(fixed_hex(evaluator_hex)?);
    let trader = Pubkey::new_from_array([50 + case_id; 32]);
    let blockhash = [100 + case_id; 32];
    let config = DevelopmentConfig::new(
        INTERFACE_ID,
        "localnet",
        [7; 32],
        LEV_PROGRAM_ID.parse()?,
        VAULT_PROGRAM_ID.parse()?,
    )?;
    let accounts = JournalInstructionAccounts {
        evaluator,
        trader,
        challenge_id: u64::from(case_id),
        ruleset_version: 1,
    };
    let account = setl8_sdk::derive_trading_account(&config, &trader, accounts.challenge_id).0;
    let previous = journal::genesis_hash(&NativeSha256, &account.to_bytes());
    let (batch_kind, event, markets) = match (kind, reason) {
        ("post_journal", None) => (
            BatchKind::PostJournal,
            JournalEvent::Fee {
                kind: FeeKind::Holding,
                market: 3,
                amount: 1,
                time: 1,
            },
            vec![3],
        ),
        ("report_fail", Some(value @ 0..=1)) => {
            let fail = FailReason::try_from(value).map_err(|_| anyhow!("fail reason"))?;
            (
                if value == 0 {
                    BatchKind::ReportFailStaticFloor
                } else {
                    BatchKind::ReportFailPhaseQuick
                },
                JournalEvent::Fail {
                    time: 1,
                    reason: fail,
                    b_after: 0,
                    proof: journal::NO_PROOF,
                },
                vec![],
            )
        }
        _ => return Err(anyhow!("kind/reason")),
    };
    let batch = JournalBatch {
        first_seq: 1,
        prev_hash: previous,
        events: vec![event],
        proofs: vec![],
    };
    let payload = batch.to_bytes().map_err(|_| anyhow!("batch encoding"))?;
    let (ending_hash, ending_sequence) = journal::apply_batch(&NativeSha256, &previous, 1, &batch)
        .map_err(|_| anyhow!("batch hash"))?;
    let work = JournalWork {
        kind: batch_kind,
        encoded_hex: hex::encode(&payload),
        markets,
        cu_limit: 271_000,
        tx_format: if format == "legacy" {
            TxFormat::Legacy
        } else {
            TxFormat::V0Lookup
        },
        seq: ending_sequence,
        journal_hash: hex::encode(ending_hash),
        account_after: json!({"synthetic": true}),
        samples_committed: 0,
        intents_committed_bytes: 0,
    };
    let sdk_batch = setl8_publisher::sdk_batch(&work)?;
    let plan = setl8_sdk::build_evaluator_batch_plan(&config, &accounts, &sdk_batch)?;
    let mut lookups = vec![];
    if format == "v0" {
        let mut data = vec![0; 56];
        data[..4].copy_from_slice(&1u32.to_le_bytes());
        data[4..12].copy_from_slice(&u64::MAX.to_le_bytes());
        data[12..20].copy_from_slice(&50u64.to_le_bytes());
        for meta in &plan.plan.instructions[1].accounts {
            if !meta.is_signer && meta.pubkey != *config.lev_program_id() {
                data.extend_from_slice(meta.pubkey.as_ref());
            }
        }
        lookups.push(LookupTableInput {
            address: Pubkey::new_from_array([150 + case_id; 32]),
            owner: "AddressLookupTab1e1111111111111111111111111".parse()?,
            data,
            observed_slot: 51,
        });
    }
    let priority = priority_micro_lamports
        .as_deref()
        .map(decimal)
        .transpose()?;
    let compiled = setl8_publisher::compile(
        &work,
        &config,
        &accounts,
        blockhash,
        priority,
        lookups.clone(),
    )?;
    ensure!(compiled.required_signers == vec![evaluator], "signer set");
    let request = SignRequest {
        account: account.to_bytes(),
        work_id: i64::from(case_id),
        attempt_id: i64::from(case_id),
        lease_epoch: 1,
        holder: "synthetic-rust-publisher".into(),
        message: compiled.serialized_message,
        message_sha256: String::new(),
        last_valid_block_height: 100,
    };
    let request = SignRequest {
        message_sha256: digest(&request.message),
        ..request
    };
    request.validate_hash()?;
    let snapshots: Vec<Value> = lookups
        .into_iter()
        .map(|table| {
            json!({"address": hex::encode(table.address.to_bytes()), "owner": hex::encode(table.owner.to_bytes()), "data_hex": hex::encode(table.data), "observed_slot": table.observed_slot})
        })
        .collect();
    Ok(json!({
        "version": "setl8-sign-rust-produced-v1", "synthetic": true,
        "producer": "setl8_publisher::compile", "case_id": case_id,
        "publisher_request": {
            "account": hex::encode(request.account), "work_id": request.work_id.to_string(),
            "attempt_id": request.attempt_id.to_string(), "lease_epoch": request.lease_epoch.to_string(),
            "holder": request.holder, "message_base64": STANDARD.encode(&request.message),
            "message_sha256": request.message_sha256,
            "last_valid_block_height": request.last_valid_block_height.to_string()
        },
        "facts": {
            "genesis_hash": hex::encode(config.genesis_hash()), "trader": hex::encode(trader.to_bytes()),
            "challenge_id": accounts.challenge_id.to_string(), "ruleset_version": accounts.ruleset_version,
            "payload_hex": work.encoded_hex, "markets": work.markets, "cu_limit": work.cu_limit.to_string(),
            "kind": if kind == "post_journal" { "PostJournal" } else { "ReportFail" }, "reason": reason,
            "format": format, "ending_sequence": work.seq.to_string(), "ending_hash": work.journal_hash,
            "previous_hash": hex::encode(previous), "blockhash": hex::encode(blockhash),
            "priority_micro_lamports": priority_micro_lamports, "lookups": snapshots,
            "transaction_size": compiled.transaction_size
        }
    }))
}

fn verify(
    original_message_base64: &str,
    original_message_sha256: &str,
    returned_message_sha256: &str,
    evaluator_hex: &str,
    signature_hex: &str,
) -> Result<Value> {
    ensure!(original_message_base64.len() <= 1644, "message bound");
    let message = STANDARD.decode(original_message_base64)?;
    ensure!(
        !message.is_empty()
            && message.len() <= 1232
            && STANDARD.encode(&message) == original_message_base64,
        "message encoding"
    );
    fixed_hex::<32>(original_message_sha256)?;
    fixed_hex::<32>(returned_message_sha256)?;
    let key = VerifyingKey::from_bytes(&fixed_hex(evaluator_hex)?)?;
    let signature = Signature::from_bytes(&fixed_hex(signature_hex)?);
    let computed_hash = digest(&message);
    let hash_matches =
        computed_hash == original_message_sha256 && computed_hash == returned_message_sha256;
    let signature_valid = key.verify_strict(&message, &signature).is_ok();
    Ok(json!({
        "version": "setl8-sign-rust-verified-v1", "synthetic": true,
        "verifier": "ed25519-dalek-2.2.0-verify_strict", "message_sha256": computed_hash,
        "message_size": message.len(), "hash_matches": hash_matches,
        "signature_valid": signature_valid, "accepted": hash_matches && signature_valid,
        "recompiled": false
    }))
}

fn process(input: Input) -> Result<Value> {
    match input {
        Input::Produce {
            version,
            evaluator_hex,
            case_id,
            format,
            kind,
            reason,
            priority_micro_lamports,
        } => {
            ensure!(version == "setl8-sign-rust-fixture-v1", "version");
            produce(
                &evaluator_hex,
                case_id,
                &format,
                &kind,
                reason,
                priority_micro_lamports,
            )
        }
        Input::Verify {
            version,
            original_message_base64,
            original_message_sha256,
            returned_message_sha256,
            evaluator_hex,
            signature_hex,
        } => {
            ensure!(version == "setl8-sign-rust-fixture-v1", "version");
            verify(
                &original_message_base64,
                &original_message_sha256,
                &returned_message_sha256,
                &evaluator_hex,
                &signature_hex,
            )
        }
    }
}

fn run() -> Result<()> {
    let mut bytes = vec![];
    io::stdin()
        .take((MAX_INPUT + 1) as u64)
        .read_to_end(&mut bytes)?;
    ensure!(bytes.len() <= MAX_INPUT, "input bound");
    let input: Input = serde_json::from_slice(&bytes)?;
    let output = serde_json::to_string(&process(input)?)?;
    ensure!(output.len() <= MAX_OUTPUT, "output bound");
    println!("{output}");
    Ok(())
}

fn main() {
    if run().is_err() {
        eprintln!("RUST_FIXTURE_INPUT_OR_PROCESSING_REJECTED");
        std::process::exit(1);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn producer_rejects_outside_matrix_and_numeric_ambiguity() {
        let public_key = "08".repeat(32);
        assert!(produce(&public_key, 0, "legacy", "post_journal", None, None).is_err());
        assert!(produce(&public_key, 1, "v1", "post_journal", None, None).is_err());
        assert!(produce(&public_key, 1, "legacy", "report_fail", Some(2), None).is_err());
        assert!(produce(&public_key, 1, "legacy", "post_journal", Some(0), None).is_err());
        for value in ["01", "-1", "18446744073709551616"] {
            assert!(decimal(value).is_err());
        }
        assert_eq!(decimal("18446744073709551615").unwrap(), u64::MAX);
    }

    #[test]
    fn typed_input_rejects_duplicates_unknown_fields_and_numeric_fee() {
        for input in [
            r#"{"action":"produce","version":"x","version":"y"}"#,
            r#"{"action":"produce","version":"x","private_key":"never-accepted"}"#,
            r#"{"action":"produce","version":"x","evaluator_hex":"08","case_id":1,"format":"legacy","kind":"post_journal","priority_micro_lamports":1}"#,
        ] {
            assert!(serde_json::from_str::<Input>(input).is_err());
        }
    }

    #[test]
    fn fixed_hex_rejects_noncanonical_width_case_and_characters() {
        for value in ["AA".repeat(32), "00".repeat(31), "gg".repeat(32)] {
            assert!(fixed_hex::<32>(&value).is_err());
        }
    }
}
