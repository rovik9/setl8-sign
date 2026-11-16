import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { FixtureSigner } from '../src/fixture.mjs';
import { Store } from '../src/store.mjs';
import { evaluate } from '../src/policy.mjs';
import { validateRequest } from '../src/core.mjs';
import { BOUNDS, callRust, contextFromRust, runBridge } from './bridge.mjs';
import { M2_ROOT, RUST_BINARY, verifyDependencies, verifyPreservation } from './guard.mjs';

let completedResults = null;

test('18 actual Rust publisher messages pass unchanged through Node inspection, durable fixture signing and Rust verification', async () => {
  const results = await runBridge();
  assert.equal(results.successful_cases, 18);
  assert.equal(results.focused_rejection_checks, 171);
  assert.equal(results.rust_verifications, 54);
  assert.equal(results.fixture_store.fixture_signatures, 18);
  assert.equal(results.fixture_store.decisions, 99);
  assert.equal(results.operational_store.fixture_signatures, 0);
  assert.equal(results.operational_store.decisions, 18);
  assert.equal(results.javascript_compiler_used, false);
  assert.equal(results.preservation.unchanged, true);
  assert(results.cases.filter(sample => sample.format === 'v0').every(sample => sample.loaded_accounts > 0));
  writeFileSync(resolve(M2_ROOT, 'evidence/latest-run.json'), JSON.stringify(results, null, 2) + '\n', { mode: 0o600 });
  completedResults = results;
});

test('Rust helper rejects malformed, excessive, unknown, duplicate and out-of-contract inputs with a bounded diagnostic', () => {
  const input = { action: 'produce', version: 'setl8-sign-rust-fixture-v1', evaluator_hex: '08'.repeat(32), case_id: 1, format: 'legacy', kind: 'post_journal', reason: null, priority_micro_lamports: null };
  const variants = ['{', 'x'.repeat(16385), JSON.stringify({ ...input, unknown: true }), JSON.stringify(input).replace('"case_id":1', '"case_id":1,"case_id":2'), JSON.stringify({ ...input, case_id: 33 }), JSON.stringify({ ...input, priority_micro_lamports: '18446744073709551616' })];
  for (const bytes of variants) {
    const child = spawnSync(RUST_BINARY, [], { input: bytes, encoding: 'utf8', timeout: BOUNDS.subprocessMs, maxBuffer: BOUNDS.outputBytes });
    assert.equal(child.status, 1);
    assert.equal(child.stdout, '');
    assert.equal(child.stderr.trim(), 'RUST_FIXTURE_INPUT_OR_PROCESSING_REJECTED');
  }
  assert.throws(() => callRust({ value: 'x'.repeat(BOUNDS.inputBytes) }), /M2_RUST_INPUT_BOUND/);
});

test('a priority price above JavaScript safe-integer range stays exact and is refused by the unchanged fee policy', async () => {
  const dependencies = await verifyDependencies();
  const signer = new FixtureSigner();
  try {
    const produced = callRust({ action: 'produce', version: 'setl8-sign-rust-fixture-v1', evaluator_hex: signer.publicKey, case_id: 31, format: 'v0', kind: 'post_journal', reason: null, priority_micro_lamports: '9007199254740993' });
    assert.equal(produced.facts.priority_micro_lamports, '9007199254740993');
    const { randomUUID } = await import('node:crypto');
    const sample = contextFromRust(produced, signer, dependencies.loaded, randomUUID());
    const decision = await evaluate(validateRequest(sample.request), sample.context, dependencies.loaded, { fixture: true });
    assert.equal(decision.status, 'refused');
    assert(decision.reasons.includes('FEE_BUDGET'));
    assert.equal(decision.inspection.source_surface.priority_micro_lamports, '9007199254740993');
    writeFileSync(resolve(M2_ROOT, 'evidence/priority-precision.json'), JSON.stringify({ synthetic: true, signed: false, produced, decision }, null, 2) + '\n', { mode: 0o600 });
  } finally { signer.close(); }
});

test('the bridge exposes no key-import or operational signing arguments', () => {
  const child = spawnSync(process.execPath, [resolve(M2_ROOT, 'bridge.mjs'), '--private-key', 'not-read'], { encoding: 'utf8', timeout: BOUNDS.subprocessMs, maxBuffer: BOUNDS.outputBytes });
  assert.equal(child.status, 1);
  assert.equal(child.stdout, '');
  assert(child.stderr.includes('M2_CLI_ARGUMENTS'));
});

test('stored original bytes and fixture signature remain Rust-verifiable after reopening; accepted M1 files remain byte-identical', () => {
  assert(completedResults, 'Current matrix must pass before reopening its store');
  const results = completedResults;
  const artifact = JSON.parse(readFileSync(resolve(results.artifacts_directory, results.cases[0].artifact)));
  const store = new Store(results.artifacts_directory, { mode: 'fixture', readOnly: true });
  try {
    const identity = validateRequest(artifact.request).identity;
    const record = store.get(identity);
    const signature = store.fixtureSignature(identity);
    const result = callRust({ action: 'verify', version: 'setl8-sign-rust-fixture-v1', original_message_base64: record.request.message_base64, original_message_sha256: record.decision.message_sha256, returned_message_sha256: signature.message_hash, evaluator_hex: signature.public_key, signature_hex: signature.signature });
    assert.equal(result.accepted, true);
    assert.equal(result.recompiled, false);
    writeFileSync(resolve(M2_ROOT, 'evidence/reopened-rust-verification.json'), JSON.stringify({ synthetic: true, identity, verification: result, preservation: verifyPreservation() }, null, 2) + '\n', { mode: 0o600 });
  } finally { store.close(); }
});
