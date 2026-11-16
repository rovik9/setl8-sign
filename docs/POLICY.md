# Inspection policy and trust sources

Policy version: `setl8-sign-m1-v1`. SHA-256 of the canonical policy configuration is stored with each decision. All approval statuses in this milestone are explicitly fixture-only; operational mode has no switch that enables signing.

## Exact compiled bytes

The input contains the full serialized Solana message, without the transaction signature vector. SHA-256 covers the decoded original message bytes. The signer's cursor parser validates every length, minimal short-u16 encoding, the message header, account and program indices, required signer privileges, loaded-address counts and complete consumption. The total transaction, including the required signatures, must fit the pinned legacy/v0 1,232-byte packet limit. Versions beyond legacy and v0 are refused, even if a current network supports them.

The parser inspects static accounts independently. v0 policy resolution requires an exact set of trusted lookup snapshots and appends all loaded writable addresses before all loaded readonly addresses, across tables. Duplicate accounts, duplicate tables/indices, empty lookup entries, invalid indices, unresolved accounts, writable/signing programs and trailing bytes are refused. The SDK validates raw lookup ownership, size, activation and observation after extension; raw bytes and observation slots are persisted in fixture contexts. None of these structural checks authenticates an RPC source.

## Allowlist derived from the actual publisher

Read-only sources: backend `crates/publisher/src/lib.rs`, `docs/SERVICE_CONTRACTS.md`, `docs/UPSTREAM.md`, storage `prepare_message`, migration 0001; SDK `journal-instructions.ts`, `transaction.ts`, `bindings-lev.ts`, canonical journal decoders/hashes, PDA helpers and compatibility/status documents. The historical runtime is `2c70883ac805f02844530cab5989a98f769ef73e`; SDK is `0.1.0-dev.4`, profile `setl8-sdk-dev-v1`. No canonical export was changed.

The message must contain exactly:

1. ComputeBudget `SetComputeUnitLimit` (tag 2, exact five bytes, zero accounts), with the exact trusted job `cu_limit`, in `1..1,400,000`.
2. Optionally ComputeBudget `SetComputeUnitPrice` (tag 3, exact nine bytes, zero accounts), only when the trusted fee policy explicitly includes it. The u64 micro-lamport value must match; priority lamports use ceiling division of units × price / 1,000,000, and both priority and total fee ceilings must hold against the independently supplied base-fee evidence.
3. One lev `post_journal` (`d6b69a0bef37aeb5`) or `report_fail` (`bf4d14dbfcc56495`). ReportFail's reason is exactly StaticFloor 0 or PhaseQuick 1. The canonical decoder must consume all instruction arguments and batch bytes. Any other instruction family, program, order, duplicate budget or extra instruction is refused.

The evaluator is the sole required signer and fee payer. The program IDs are the source profile's lev and vault IDs, never a backend substitution. The source-inspection path can identify these program/instruction bytes without granting authority. Full account relationships require independent context.

| Instruction | Ordered fixed accounts | Writable accounts |
| --- | --- | --- |
| post_journal | evaluator, trading_account, config, ruleset, event_authority, program | evaluator, trading_account |
| report_fail | evaluator, trading_account, config, ruleset, wallet, sector_authority, vault_program, product_registry, vault_trader_state, event_authority, program | evaluator, trading_account, wallet, vault_trader_state |

At most eight strictly ascending market IDs contribute the exact expected readonly market PDA suffix. The SDK derives the trading-account PDA from trader/challenge ID, config/ruleset/event-authority and report-fail vault-related addresses from the source profile. Every ordered application slot must match. The complete resolved account set and aggregate signer/writable privileges must equal the expected union, including the invoked programs. Surplus unused accounts and excess privileges fail.

The exact canonical batch payload must match the trusted immutable work. Batch `firstSeq` must be the independently known account sequence + 1, `prevHash` must match the account journal hash, and the ending sequence/hash must match the job. The SDK computes each journal hash with the exact event/proof encoding. The signer does not reproduce evaluator eligibility, CU recommendations, transaction-format choices, lifecycle semantics or proof admission policy. Hashing a price proof does not authenticate its signed update or establish market eligibility.

## Authoritative facts

An actual signing decision would require independently authenticated evidence for the following facts. The normal milestone adapter reports each dependency unavailable.

| Fact | Required independent source | Implemented milestone source |
| --- | --- | --- |
| Cluster/genesis, deployed program/binary/build identity | Reviewed release and independently authenticated chain observations | Unavailable |
| Trader/challenge/ruleset/evaluator, account owners and frozen config | Verified account/config provenance and authorized immutable origin | Unavailable |
| Work bytes, exact ending sequence/hash, kind, markets, budget/format | Authorized canonical runtime/job provenance joined to prepared publication | Unavailable |
| Prior journal sequence/hash, blockhash validity/heights, lookup contents | Independent fresh chain evidence under an approved trust policy | Unavailable |
| Backend principal, namespace and current lease/epoch/prepared attempt | Authenticated service and independently read current fencing authority | Unavailable |
| Authority key and release permission | Reviewed custody/authentication/dead-man policy | Unavailable |

Synthetic fixture contexts label all provenance `fixture:<run UUID>`. They supply artificial chain state, fee facts and fencing state solely to test the inspector. The CLI never accepts such a context from a backend request. Library fixture APIs and persisted fixture mode are explicit development tooling, not an authentication boundary for an attacker with local code execution.

The configuration's genesis hash is checked for consistency with the source SDK and persisted, but there is no real network observation proving it. The origin configuration digest is included in identity conflict/release checks; no canonical configuration hash, deployment attestation or lifecycle precondition is invented. Fixture proof-free Fee/Fail events are codec exercises, not approved evaluator outputs for trading.

## Refusal behavior

Malformed request envelopes fail before durable intake with a bounded error. A well-formed identity with malformed message bytes receives a durable decision containing a specific parser reason. Missing dependency results remain `unavailable`, with `REVIEWED_RELEASE_UNAVAILABLE`, `AUTHENTICATED_BACKEND_UNAVAILABLE`, `TRUSTED_CHAIN_EVIDENCE_UNAVAILABLE`, `FENCING_AUTHORITY_UNAVAILABLE` and `PRODUCTION_CUSTODY_UNAVAILABLE`; missing SDK or trusted lookup evidence adds its own reason. Structural program/instruction mismatches add their own reason when source decoding is available.

Fixture policy refusals distinguish hash, origin/account/PDA, program/instruction/account/privilege, sequence/hash/payload, CU/fee, blockhash/lease, lookup and trust-source failures. Canonical SDK decoder errors become the stable bounded `SDK_SOURCE_DECODE_REJECTED` or `SDK_OR_CONTEXT_REJECTED`; raw dependency messages are not reflected.

SDK evidence hashes detect local drift of the selected historical package, lockfile, sources and compiled JS. They do not attest the compiler that produced dist, the transitive installed packages, upstream review or a deployed binary. Future reviewed releases require a deliberate separate integration and policy-version review; this work did not rebaseline the historical pins.
