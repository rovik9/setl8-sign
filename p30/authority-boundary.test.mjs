import assert from 'node:assert/strict';
import test from 'node:test';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes } from 'node:crypto';
import { canonical, hex, sha256, validateRequest } from '../src/core.mjs';
import { buildFixture, FixtureSigner } from '../src/fixture.mjs';
import { loadSdk } from '../src/sdk.mjs';
import { evaluate } from '../src/policy.mjs';
import { parseMessage } from '../src/message.mjs';
import { decide, operationalResponse } from '../src/service.mjs';
import { Store } from '../src/store.mjs';

const ROOT = fileURLToPath(new URL('./', import.meta.url));
const reference = JSON.parse(readFileSync(resolve(ROOT, 'public-reference.json')));
const loaded = await loadSdk();
const { sdk } = loaded;
const clone = value => JSON.parse(canonical(value));
const observed = [];
const parent = resolve(ROOT, 'data');
assert.equal(realpathSync(ROOT), ROOT.slice(0, -1));
if (!existsSync(parent)) mkdirSync(parent, { mode: 0o700 });
assert.equal(lstatSync(parent).isSymbolicLink(), false);
assert.equal(lstatSync(parent).mode & 0o077, 0);
const runDirectory = mkdtempSync(resolve(parent, 'boundaries-'));
let caseNumber = 0;

async function setup(context) {
  const fixture = await buildFixture(loaded);
  context.after(() => fixture.signer.close());
  const directory = resolve(runDirectory, `group-${++caseNumber}`);
  const fixtureStore = new Store(directory, { mode: 'fixture', create: true });
  const operational = new Store(resolve(directory, 'operational'), { create: true });
  context.after(() => { fixtureStore.close(); operational.close(); });
  return { ...fixture, fixtureStore, operational, index: 0 };
}

function variant(group, bytes = group.compiled.serializedMessage) {
  const request = { ...group.request, attempt_id: String(100 + ++group.index), message_base64: Buffer.from(bytes).toString('base64'), message_sha256: sha256(bytes) };
  const context = clone(group.context);
  context.fence.attempt_id = request.attempt_id;
  context.fence.message_sha256 = request.message_sha256;
  return { request, context };
}

function compile(group, instruction, payer = group.accounts.evaluator, units = 271000) {
  return sdk.compileUnsignedTransaction(group.config, { feePayer: payer, recentBlockhash: group.transaction.recentBlockhash, instructions: [instruction], computeUnitLimit: units, format: 'legacy' });
}

async function refuse(group, sample, name, expectedReason = null) {
  const record = await decide(group.fixtureStore, sample.request, { loaded, fixtureContext: sample.context });
  assert.equal(record.decision.status, 'refused', name);
  if (expectedReason) assert(record.decision.reasons.includes(expectedReason), `${name}: ${record.decision.reasons}`);
  await assert.rejects(group.signer.signApproved(group.fixtureStore, record.identity, sample.context, loaded));
  assert.equal(group.fixtureStore.state(record.identity), 'DECISION');
  assert.equal(group.fixtureStore.verify().fixture_signatures, 0);
  const normal = operationalResponse(await decide(group.operational, sample.request, { loaded, fixtureContext: sample.context }));
  assert.equal(normal.decision.status, 'unavailable');
  assert.equal(normal.signature, null);
  for (const reason of ['REVIEWED_RELEASE_UNAVAILABLE', 'AUTHENTICATED_BACKEND_UNAVAILABLE', 'TRUSTED_CHAIN_EVIDENCE_UNAVAILABLE', 'FENCING_AUTHORITY_UNAVAILABLE', 'PRODUCTION_CUSTODY_UNAVAILABLE']) assert(normal.decision.reasons.includes(reason));
  observed.push({ name, synthetic: true, fixture: { status: record.decision.status, reasons: record.decision.reasons, state: record.state }, operational: { status: normal.decision.status, reasons: normal.decision.reasons, signature: normal.signature }, signature_creation_started: false, request: sample.request });
}

function purchase(group, trader) {
  const publicKey = () => new sdk.PublicKey(randomBytes(32));
  return sdk.buildOpenAccountPlan(group.config, { trader, nextChallengeId: 1n, rulesetVersion: 1, vaultBuildProfile: 'localnet', traderTokenAccount: publicKey(), mint: new sdk.PublicKey(reference.test_mints.usdc), vaultSl8TokenAccount: publicKey(), feeTokenAccount: publicKey() }, 0);
}

test('historical source fixture inspection remains usable; the public P30 tuple is not an accepted signer profile', async context => {
  const group = await setup(context);
  const baseline = await evaluate(validateRequest(group.request), group.context, loaded, { fixture: true });
  assert.equal(baseline.status, 'fixture_approved');
  assert.equal(baseline.authority, 'disposable-synthetic-fixture-only');
  const normal = operationalResponse(await decide(group.operational, group.request, { loaded, fixtureContext: group.context }));
  assert.equal(normal.decision.status, 'unavailable');
  assert.equal(normal.signature, null);
  assert.throws(() => sdk.createDevelopmentConfig({ interfaceId: sdk.protocol.interfaceId, cluster: reference.cluster, genesisHash: new sdk.PublicKey(reference.genesis_hash).toBytes(), levProgramId: new sdk.PublicKey(reference.programs.lev.id), vaultProgramId: new sdk.PublicKey(reference.programs.vault.id) }));
  assert.equal(group.fixtureStore.verify().fixture_signatures, 0);
});

test('unsigned purchase message and transaction packet stay trader responsibilities and cannot enter evaluator signing', async context => {
  const group = await setup(context);
  const wallet = new FixtureSigner();
  context.after(() => wallet.close());
  const trader = new sdk.PublicKey(Buffer.from(wallet.publicKey, 'hex'));
  const plan = purchase(group, trader);
  const compiled = compile(group, plan.instructions[1], trader, plan.computeUnitLimit);
  assert.deepEqual(compiled.requiredSigners.map(key => hex(key.toBytes())), [wallet.publicKey]);
  assert(compiled.unsignedTransaction.subarray(1, 65).every(byte => byte === 0));
  assert.equal(parseMessage(compiled.serializedMessage).accounts[0].address, wallet.publicKey);
  await refuse(group, variant(group, compiled.serializedMessage), 'historical-unsigned-open-account-message', 'INSTRUCTION_ALLOWLIST');
  await refuse(group, variant(group, compiled.unsignedTransaction), 'unsigned-full-transaction-is-not-a-signing-message');
  const retargeted = plan.instructions[1];
  retargeted.programId = new sdk.PublicKey(reference.programs.lev.id);
  await refuse(group, variant(group, compile(group, retargeted, trader, plan.computeUnitLimit).serializedMessage), 'synthetic-purchase-retargeted-to-public-p30-id', 'PROGRAM_SUBSTITUTION');
  const evaluatorPurchase = purchase(group, group.accounts.evaluator);
  await refuse(group, variant(group, compile(group, evaluatorPurchase.instructions[1], group.accounts.evaluator, evaluatorPurchase.computeUnitLimit).serializedMessage), 'purchase-with-evaluator-public-key-as-payer-still-refused', 'INSTRUCTION_ALLOWLIST');
});

test('journal bytes using the P30 program or an arbitrary program cannot inherit historical evaluator authority', async context => {
  const group = await setup(context);
  for (const [name, address] of [['public-p30-program', reference.programs.lev.id], ['arbitrary-devnet-program-claim', new sdk.PublicKey(randomBytes(32)).toBase58()]]) {
    const plan = sdk.buildEvaluatorBatchPlan(group.config, group.accounts, group.input);
    plan.instructions[1].programId = new sdk.PublicKey(address);
    const sample = variant(group, compile(group, plan.instructions[1]).serializedMessage);
    sample.context.profile.lev_program = address;
    await refuse(group, sample, name, 'PROGRAM_SUBSTITUTION');
  }
});

test('public admin identities, admin instructions and backend approval claims do not grant evaluator signing', async context => {
  const group = await setup(context);
  const instruction = sdk.levBindings.buildSetPausedInstruction(group.config, { config: sdk.deriveSectorConfig(group.config)[0], adminA: new sdk.PublicKey(reference.admins.lev_a), adminB: new sdk.PublicKey(reference.admins.lev_b), eventAuthority: sdk.deriveEventAuthority(group.config)[0], program: group.config.levProgramId }, { paused: true });
  await refuse(group, variant(group, compile(group, instruction).serializedMessage), 'source-admin-instruction-with-public-p30-admin-signers', 'INSTRUCTION_ALLOWLIST');
  const adminIdentity = variant(group);
  adminIdentity.context.origin.evaluator = hex(new sdk.PublicKey(reference.admins.lev_a).toBytes());
  await refuse(group, adminIdentity, 'public-admin-key-is-not-evaluator-context', 'SIGNER_MISMATCH');
  const adminClaim = variant(group);
  adminClaim.context.admin_approved = true;
  await refuse(group, adminClaim, 'admin-approval-context-field-is-not-authority', 'INVALID_FIELDS');
  assert.throws(() => validateRequest({ ...group.request, admin_approved: true }), /INVALID_FIELDS/);
  assert.throws(() => validateRequest({ ...group.request, trusted_context: group.context }), /INVALID_FIELDS/);
});

test('P30 profile names, candidate versions and cluster labels cannot relax the existing source-only policy', async context => {
  const group = await setup(context);
  const proposed = variant(group);
  proposed.context.profile.interface_id = reference.proposed_profile_id;
  await refuse(group, proposed, 'proposed-deployment-profile-is-not-wire-or-authority-profile', 'PROFILE_MISMATCH');
  const candidate = variant(group);
  candidate.context.profile.sdk_version = '0.1.0-dev.5';
  await refuse(group, candidate, 'proposed-sdk-version-is-not-accepted-signer-release', 'PROFILE_MISMATCH');
  const tuple = variant(group);
  Object.assign(tuple.context.profile, { cluster: reference.cluster, genesis_hash: hex(new sdk.PublicKey(reference.genesis_hash).toBytes()), lev_program: reference.programs.lev.id, vault_program: reference.programs.vault.id });
  await refuse(group, tuple, 'public-tuple-is-not-a-reviewed-journal-signing-context', 'SDK_OR_CONTEXT_REJECTED');
  const relabeled = variant(group);
  relabeled.context.profile.genesis_hash = hex(new sdk.PublicKey(reference.genesis_hash).toBytes());
  const synthetic = await evaluate(validateRequest(relabeled.request), relabeled.context, loaded, { fixture: true });
  assert.equal(synthetic.status, 'fixture_approved');
  const response = operationalResponse(await decide(group.operational, relabeled.request, { loaded, fixtureContext: relabeled.context }));
  assert.equal(response.decision.status, 'unavailable');
  assert.equal(response.signature, null);
  assert.equal(response.decision.authority, 'none');
  observed.push({ name: 'devnet-genesis-bytes-under-localnet-label-remain-only-synthetic', synthetic: true, fixture_inspection_status: synthetic.status, fixture_signature_created: false, operational: { status: response.decision.status, signature: response.signature, reasons: response.decision.reasons } });
});

test('missing or stale independent identity and journal sequence evidence remains unavailable even with parseable exact bytes', async context => {
  const group = await setup(context);
  const mutations = [
    ['missing-account-identity', sample => { delete sample.context.origin; }, 'INVALID_FIELDS'],
    ['missing-journal-sequence', sample => { delete sample.context.chain.sequence; }, 'INVALID_FIELDS'],
    ['stale-chain-observation', sample => { sample.context.chain.observed_at_ms = Date.now() - 60000; sample.context.chain.valid_until_ms = Date.now() - 1; }, 'CHAIN_EVIDENCE_STALE'],
    ['backend-sequence-and-origin-claims-are-not-independent', sample => { sample.context.origin.provenance = 'backend-claim'; sample.context.chain.provenance = 'backend-claim'; }, 'TRUST_SOURCE_UNAVAILABLE']
  ];
  for (const [name, mutate, reason] of mutations) { const sample = variant(group); mutate(sample); await refuse(group, sample, name, reason); }
  const absentSdk = operationalResponse(await decide(group.operational, { ...group.request, attempt_id: '999' }, { loaded: null, fixtureContext: group.context }));
  assert.equal(absentSdk.signature, null);
  assert.equal(absentSdk.decision.status, 'unavailable');
  assert(absentSdk.decision.reasons.includes('SDK_ADAPTER_UNAVAILABLE'));
  observed.push({ name: 'missing-accepted-source-adapter-also-unavailable', synthetic: true, operational: { status: absentSdk.decision.status, signature: absentSdk.signature, reasons: absentSdk.decision.reasons } });
});

test.after(() => {
  assert(observed.length >= 18);
  writeFileSync(resolve(ROOT, 'evidence/regression-results.json'), JSON.stringify({ synthetic: true, scope: 'P30 authority/profile confusion only; no deployed compatibility claim', observed, observation_count: observed.length, fixture_signatures_created: 0, operational_signatures_created: 0, chain_observations: 0, rust_rebuilds: 0, m2_campaign_reruns: 0, stores_directory: runDirectory, sdk_evidence_sha256: loaded.evidenceHash }, null, 2) + '\n', { mode: 0o600 });
});
