import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';
import { generateKeyPairSync, randomBytes } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { canonical, hex, sha256 } from '../src/core.mjs';
import { parseMessage } from '../src/message.mjs';
import { Store } from '../src/store.mjs';
import { decide, operationalResponse } from '../src/service.mjs';
import { BLOCKERS, DRAFT, REFERENCE, recordReview, reviewPreflight } from './preflight.mjs';

const { PublicKey, ComputeBudgetProgram, TransactionInstruction, TransactionMessage } = createRequire('/Users/rovik/Documents/setl8-sdk/packages/typescript/package.json')('@solana/web3.js');
const ROOT = fileURLToPath(new URL('./', import.meta.url));
const clone = value => JSON.parse(canonical(value));
const findings = [];
const parent = resolve(ROOT, 'data');
if (!existsSync(parent)) mkdirSync(parent, { mode: 0o700 });
assert(lstatSync(parent).isDirectory() && !lstatSync(parent).isSymbolicLink() && (lstatSync(parent).mode & 0o077) === 0);
const directory = mkdtempSync(resolve(parent, 'review-'));
const fixtureScope = 'synthetic-not-an-activated-account';

function disposablePublicKey() {
  const { publicKey } = generateKeyPairSync('ed25519');
  return new PublicKey(publicKey.export({ format: 'der', type: 'spki' }).subarray(-32));
}

function sample({ purpose = 'post_journal', priority = null, format = 'legacy', program = REFERENCE.lev.id, payer = REFERENCE.evaluator_public_key } = {}) {
  const account = disposablePublicKey();
  const blockhash = new PublicKey(randomBytes(32));
  const application = new TransactionInstruction({ programId: new PublicKey(program), keys: [{ pubkey: account, isSigner: false, isWritable: true }, { pubkey: new PublicKey(Buffer.from(REFERENCE.config_hex, 'hex')), isSigner: false, isWritable: false }, { pubkey: new PublicKey(Buffer.from(REFERENCE.ruleset_hex, 'hex')), isSigner: false, isWritable: false }, { pubkey: new PublicKey(REFERENCE.vault.id), isSigner: false, isWritable: false }], data: Buffer.from('opaque-fixture-no-action-codec', 'utf8') });
  const instructions = [ComputeBudgetProgram.setComputeUnitLimit({ units: 271000 }), ...(priority === null ? [] : [ComputeBudgetProgram.setComputeUnitPrice({ microLamports: BigInt(priority) })]), application];
  const transaction = new TransactionMessage({ payerKey: new PublicKey(payer), recentBlockhash: blockhash.toBase58(), instructions });
  const message = Buffer.from((format === 'legacy' ? transaction.compileToLegacyMessage() : transaction.compileToV0Message()).serialize());
  const parsed = parseMessage(message);
  const now = Date.now();
  const request = { version: 'setl8-sign-request-v1', backend_instance: 'synthetic-p30-review-only', account: hex(account.toBytes()), work_id: '1', attempt_id: '1', lease_epoch: '1', holder: 'fixture-public-claims-only', message_base64: message.toString('base64'), message_sha256: sha256(message), last_valid_block_height: '100' };
  const plan = { scope_id: fixtureScope, account: request.account, purpose_claim: purpose, action_ordinal: 0, compute_units: 271000, instruction_sha256: sha256(application.data), ordered_accounts: application.keys.map(meta => hex(meta.pubkey.toBytes())), account_privileges: { compute_program: REFERENCE.compute_program_hex, accounts: parsed.accounts.map(({ address, signer, writable }) => ({ address, signer, writable })) }, expected_sequence: '0', expected_previous_hash: 'ab'.repeat(32), fee_cap_lamports: '10000', run_fee_cap_lamports: '30000', rent_cap_lamports: '0' };
  const observation = { kind: 'synthetic-review-fixture', cluster: 'devnet', genesis_hex: REFERENCE.genesis_hex, lev_image_sha256: REFERENCE.lev.image_sha256, vault_image_sha256: REFERENCE.vault.image_sha256, config_hex: REFERENCE.config_hex, ruleset_hex: REFERENCE.ruleset_hex, evaluator_hex: REFERENCE.evaluator_hex, account: request.account, sequence: '0', previous_hash: plan.expected_previous_hash, blockhash: hex(blockhash.toBytes()), current_height: '1', last_valid_block_height: '100', observed_at_ms: now, valid_until_ms: now + 15000, fee_lamports: '5000', rent_lamports: '0', prior_run_fee_lamports: '0' };
  return { request, plan, observation, now };
}

function check(value, expected = null) {
  const result = reviewPreflight(value.request, value.plan, value.observation, value.now).decision;
  assert.equal(result.status, 'unavailable');
  assert.equal(result.authority, 'none');
  assert.equal(result.signing_enabled, false);
  assert.equal(result.decoded_action, null);
  for (const blocker of BLOCKERS) assert(result.reasons.includes(blocker));
  if (expected) assert(result.reasons.includes(expected), `${expected}: ${result.reasons}`);
  findings.push({ expected, structural_binding_checks_passed: result.structural_binding_checks_passed, claimed_purpose: result.claimed_purpose, decoded_action: result.decoded_action, reasons: result.reasons });
  return result;
}

test('all four purpose claims remain undecoded and unavailable even when every synthetic structural binding matches', () => {
  for (const purpose of ['post_journal', 'confirm_pass', 'reject_pass', 'report_fail']) assert.equal(check(sample({ purpose })).structural_binding_checks_passed, true);
  assert.equal(check(sample({ priority: '0' })).structural_binding_checks_passed, true);
  assert.throws(() => REFERENCE.lev.image_sha256 = '00'.repeat(32), TypeError);
  const oversized = sample(); oversized.plan.oversized = 'x'.repeat(16385);
  assert.throws(() => reviewPreflight(oversized.request, oversized.plan, oversized.observation), /REVIEW_CONTEXT_BOUND/);
});

test('exact genesis, both program images, config, ruleset, evaluator and fresh sequence context are required', () => {
  const base = sample();
  for (const [field, value, reason] of [['genesis_hex', '00'.repeat(32), 'GENESIS_IDENTITY_MISMATCH'], ['cluster', 'mainnet-beta', 'GENESIS_IDENTITY_MISMATCH'], ['lev_image_sha256', '00'.repeat(32), 'PROGRAM_IMAGE_MISMATCH'], ['vault_image_sha256', '00'.repeat(32), 'PROGRAM_IMAGE_MISMATCH'], ['config_hex', '00'.repeat(32), 'CONFIG_IDENTITY_MISMATCH'], ['ruleset_hex', '00'.repeat(32), 'CONFIG_IDENTITY_MISMATCH'], ['evaluator_hex', '00'.repeat(32), 'CONFIGURED_EVALUATOR_MISMATCH'], ['sequence', '1', 'JOURNAL_HEAD_MISMATCH'], ['previous_hash', '00'.repeat(32), 'JOURNAL_HEAD_MISMATCH'], ['valid_until_ms', base.now, 'FRESH_CONTEXT_REQUIRED'], ['current_height', '101', 'BLOCKHASH_EVIDENCE_MISMATCH'], ['kind', 'rpc-trusted', 'REAL_AUTHORITY_CONTEXT_UNSUPPORTED']]) {
    const valueSample = clone(base); valueSample.observation[field] = value; check(valueSample, reason);
  }
  const missing = clone(base); delete missing.observation.sequence; check(missing, 'INVALID_FIELDS');
  check(sample({ payer: disposablePublicKey().toBase58() }), 'CONFIGURED_EVALUATOR_MISMATCH');
});

test('finite ordinal, zero priority/rent and exact proposed per-message/run caps cannot be relaxed', () => {
  for (const mutate of [value => value.plan.action_ordinal = 3, value => value.plan.purpose_claim = 'finalize_pass', value => value.plan.fee_cap_lamports = '10001', value => value.plan.rent_cap_lamports = '1', value => value.observation.fee_lamports = '10001', value => value.observation.rent_lamports = '1', value => value.observation.prior_run_fee_lamports = '26000']) {
    const value = sample(); mutate(value); assert.equal(check(value).structural_binding_checks_passed, false);
  }
  check(sample({ priority: '1' }), 'PRIORITY_PRICE_NOT_ZERO');
  for (const purpose of ['open_account', 'settle_claims', 'begin_heartbeat', 'set_evaluator', 'transfer', 'mint', '__proto__', 'constructor']) check(sample({ purpose }), 'PURPOSE_OUT_OF_SCOPE');
});

test('full byte consumption, exact instruction/account ordering, privileges and program IDs are checked without an invented action decoder', () => {
  check(sample({ format: 'v0' }), 'LOOKUP_PROFILE_UNREVIEWED');
  check(sample({ program: disposablePublicKey().toBase58() }), 'LEV_PROGRAM_MISMATCH');
  for (const [mutate, reason] of [[value => { value.request.message_base64 = Buffer.concat([Buffer.from(value.request.message_base64, 'base64'), Buffer.from([0])]).toString('base64'); value.request.message_sha256 = sha256(Buffer.from(value.request.message_base64, 'base64')); }, 'MESSAGE_TRAILING_BYTES'], [value => value.request.message_sha256 = '00'.repeat(32), 'MESSAGE_HASH_MISMATCH'], [value => value.plan.instruction_sha256 = '00'.repeat(32), 'EXACT_INSTRUCTION_MISMATCH'], [value => value.plan.ordered_accounts.reverse(), 'ORDERED_ACCOUNT_MISMATCH'], [value => value.plan.account_privileges.accounts[1].writable = !value.plan.account_privileges.accounts[1].writable, 'ACCOUNT_PRIVILEGE_MISMATCH'], [value => value.plan.account_privileges.compute_program = '00'.repeat(32), 'COMPUTE_PROGRAM_MISMATCH'], [value => value.plan.account = '00'.repeat(32), 'ONE_ACCOUNT_SCOPE_MISMATCH']]) {
    const value = sample(); mutate(value); check(value, reason);
  }
});

test('completed A1 is excluded; owner-claimed history is neither pending eligibility nor a new funding/settlement grant', () => {
  const value = sample();
  value.plan.account = REFERENCE.excluded_owner_claimed_completed_account_hex;
  value.request.account = value.plan.account;
  value.observation.account = value.plan.account;
  check(value, 'OWNER_CLAIMED_COMPLETED_ACCOUNT_EXCLUDED');
  const history = JSON.parse(readFileSync(resolve(ROOT, 'owner-claimed-history.json')));
  assert(history.verification.includes('no independent finalized RPC'));
  assert.equal(BigInt(history.balance_after_micro_usdc) - BigInt(history.balance_before_micro_usdc), 200000000n);
});

test('review decisions reuse durable exact-message/context deduplication without any signature path or service activation', async () => {
  const ledgerPath = resolve(directory, 'review-ledger');
  const ledger = new Store(ledgerPath, { create: true });
  const value = sample();
  const first = recordReview(ledger, value.request, value.plan, value.observation, value.now);
  const retry = recordReview(ledger, value.request, value.plan, value.observation, value.now);
  assert.equal(retry.duplicate, true);
  assert.equal(first.decision.status, 'unavailable');
  for (const mutate of [changed => changed.plan.action_ordinal = 1, changed => changed.observation.sequence = '1', changed => changed.request.holder = 'different']) {
    const changed = clone(value); mutate(changed); assert.throws(() => recordReview(ledger, changed.request, changed.plan, changed.observation, changed.now), /IDENTITY_CONFLICT/);
  }
  assert.throws(() => ledger.startSigning(first.identity), /FIXTURE_SIGNING_DISABLED/);
  ledger.close();
  const reopened = new Store(ledgerPath, { readOnly: true });
  const existingService = new Store(resolve(directory, 'existing-operational'), { create: true });
  try {
    assert.equal(reopened.get(first.identity).decision.status, 'unavailable');
    assert.equal(reopened.verify().fixture_signatures, 0);
    assert(reopened.audit(0, 100).every(event => !['SIGNING_STARTED', 'FIXTURE_SIGNATURE'].includes(event.kind)));
    const normal = operationalResponse(await decide(existingService, value.request));
    assert.equal(normal.signature, null);
    assert.equal(normal.decision.status, 'unavailable');
    assert.equal(normal.decision.authority, 'none');
    writeFileSync(resolve(ROOT, 'evidence/ledger.json'), JSON.stringify({ review: reopened.verify(), existing_operational: existingService.verify(), message_sha256: first.decision.message_sha256, policy_sha256: first.decision.policy_sha256, context_sha256: first.decision.context_sha256, signature: null }, null, 2) + '\n', { mode: 0o600 });
  } finally { reopened.close(); existingService.close(); }
});

test.after(() => writeFileSync(resolve(ROOT, 'evidence/fixtures.json'), JSON.stringify({ fixture_semantics: 'opaque action bytes; labels are untrusted purpose claims, not encoded P30 actions', authority_use: false, generated_signatures: 0, key_files_read: 0, rpc_requests: 0, candidate_builds_or_imports: 0, proposed_caps: DRAFT, observations: findings, count: findings.length, stores_directory: directory }, null, 2) + '\n', { mode: 0o600 }));
