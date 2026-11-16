import { existsSync, lstatSync, mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { canonical, digestObject, hex, parseJson, requireThat, sha256, validateRequest } from '../src/core.mjs';
import { FixtureSigner, releaseFixtureSignature } from '../src/fixture.mjs';
import { Store, verifySignature } from '../src/store.mjs';
import { decide, operationalResponse } from '../src/service.mjs';
import { parseMessage } from '../src/message.mjs';
import { M2_ROOT, RUST_BINARY, verifyBuild, verifyDependencies, verifyPreservation } from './guard.mjs';

export const BOUNDS = Object.freeze({ inputBytes: 16384, outputBytes: 65536, subprocessMs: 5000, cases: 18, runMs: 120000, artifactBytes: 65536 });
const clone = value => JSON.parse(canonical(value));

export function callRust(input) {
  const encoded = canonical(input);
  requireThat(Buffer.byteLength(encoded) <= BOUNDS.inputBytes, 'M2_RUST_INPUT_BOUND');
  const result = spawnSync(RUST_BINARY, [], { input: encoded, encoding: 'utf8', timeout: BOUNDS.subprocessMs, maxBuffer: BOUNDS.outputBytes, cwd: M2_ROOT });
  requireThat(!result.error && result.status === 0 && Buffer.byteLength(result.stdout) <= BOUNDS.outputBytes && result.stderr.length === 0, 'M2_RUST_PROCESS_REJECTED');
  return parseJson(Buffer.from(result.stdout));
}

export function contextFromRust(produced, signer, loaded, runId, now = Date.now()) {
  requireThat(produced.version === 'setl8-sign-rust-produced-v1' && produced.synthetic === true && produced.producer === 'setl8_publisher::compile', 'M2_PRODUCER_SCHEMA');
  const request = { version: 'setl8-sign-request-v1', backend_instance: `fixture-m2-${runId}`, ...produced.publisher_request };
  const facts = produced.facts;
  const provenance = `fixture:${runId}`;
  const context = {
    kind: 'synthetic-fixture-v1', run_id: runId,
    profile: { interface_id: 'setl8-sdk-dev-v1', sdk_version: '0.1.0-dev.4', runtime: '2c70883ac805f02844530cab5989a98f769ef73e', genesis_hash: facts.genesis_hash, cluster: 'localnet', lev_program: loaded.sdk.protocol.levProgramId, vault_program: loaded.sdk.protocol.vaultProgramId, sdk_evidence_hash: loaded.evidenceHash },
    origin: { account: request.account, evaluator: signer.publicKey, trader: facts.trader, challenge_id: facts.challenge_id, ruleset_version: facts.ruleset_version, configuration_sha256: digestObject({ synthetic: runId, case: produced.case_id }), provenance },
    job: { kind: facts.kind, reason: facts.reason, payload_hex: facts.payload_hex, markets: facts.markets, cu_limit: facts.cu_limit, format: facts.format, ending_sequence: facts.ending_sequence, ending_hash: facts.ending_hash },
    chain: { sequence: '0', previous_hash: facts.previous_hash, blockhash: facts.blockhash, current_height: '1', last_valid_block_height: request.last_valid_block_height, observed_at_ms: now, valid_until_ms: now + 60000, provenance },
    fence: { backend_instance: request.backend_instance, account: request.account, work_id: request.work_id, attempt_id: request.attempt_id, lease_epoch: request.lease_epoch, holder: request.holder, message_sha256: request.message_sha256, expires_ms: now + 60000, provenance },
    fee: { priority_micro_lamports: facts.priority_micro_lamports, base_fee_lamports: '5000', max_priority_fee_lamports: '1000000', max_total_fee_lamports: '1005000' },
    lookups: facts.lookups.map(table => ({ ...table, provenance }))
  };
  const validated = validateRequest(request);
  requireThat(validated.messageHash === request.message_sha256 && facts.transaction_size === validated.message.length + 65, 'M2_RUST_MESSAGE_HASH_OR_SIZE');
  return { request, context };
}

function writeArtifact(directory, name, value) {
  const encoded = JSON.stringify(value, null, 2) + '\n';
  requireThat(Buffer.byteLength(encoded) <= BOUNDS.artifactBytes, 'M2_ARTIFACT_BOUND');
  writeFileSync(resolve(directory, name), encoded, { flag: 'wx', mode: 0o600 });
  return sha256(encoded);
}

function altered(original, mutate, index) {
  const variant = clone(original);
  variant.request.attempt_id = String(1000 + index);
  variant.context.fence.attempt_id = variant.request.attempt_id;
  mutate(variant);
  return variant;
}

function alterMessage(variant, mutate) {
  const bytes = Buffer.from(variant.request.message_base64, 'base64');
  mutate(bytes, parseMessage(bytes));
  variant.request.message_base64 = bytes.toString('base64');
  variant.request.message_sha256 = sha256(bytes);
  variant.context.fence.message_sha256 = variant.request.message_sha256;
}

function uniqueOffset(bytes, value) {
  const target = Buffer.from(value, 'hex');
  const index = bytes.indexOf(target);
  requireThat(index >= 0 && bytes.lastIndexOf(target) === index, 'M2_UNIQUE_BYTE_SPAN_REQUIRED');
  return index;
}

async function rejected(store, original, mutate, index, reason, loaded) {
  const variant = altered(original, mutate, index);
  const record = await decide(store, variant.request, { loaded, fixtureContext: variant.context });
  requireThat(record.decision.status === 'refused' && record.decision.reasons.includes(reason), 'M2_EXPECTED_POLICY_REFUSAL');
  requireThat(record.state === 'DECISION', 'M2_NEGATIVE_SIGNATURE_BOUNDARY');
  return { status: record.decision.status, reasons: record.decision.reasons, identity: record.identity, signature_created: false };
}

async function expectConflict(action, reason) {
  let observed = null;
  try { await action(); } catch (error) { observed = error.code; }
  requireThat(observed === reason, 'M2_EXPECTED_CONFLICT');
  return observed;
}

export async function runBridge() {
  requireThat(process.versions.node === '22.23.2', 'M2_NODE_VERSION');
  const before = verifyPreservation();
  const dependencies = await verifyDependencies();
  const build = verifyBuild(dependencies);
  const { loaded } = dependencies;
  const parent = resolve(M2_ROOT, 'data');
  requireThat(realpathSync(M2_ROOT) === M2_ROOT, 'M2_OUTPUT_DIRECTORY');
  if (!existsSync(parent)) mkdirSync(parent, { mode: 0o700 });
  const parentInfo = lstatSync(parent);
  requireThat(parentInfo.isDirectory() && !parentInfo.isSymbolicLink() && parentInfo.uid === process.getuid() && (parentInfo.mode & 0o077) === 0, 'M2_OUTPUT_DIRECTORY');
  const directory = mkdtempSync(resolve(parent, 'bridge-'));
  const store = new Store(directory, { mode: 'fixture', create: true });
  const operationalDirectory = resolve(directory, 'operational');
  const operational = new Store(operationalDirectory, { mode: 'operational', create: true });
  const started = Date.now();
  const runId = randomUUID();
  const results = [];
  let caseId = 0;
  let negativeId = 0;
  try {
    for (const format of ['legacy', 'v0']) for (const [kind, reason] of [['post_journal', null], ['report_fail', 0], ['report_fail', 1]]) for (const priority of [null, '0', '125']) {
      requireThat(++caseId <= BOUNDS.cases && Date.now() - started < BOUNDS.runMs, 'M2_RUN_BOUND');
      const signer = new FixtureSigner();
      try {
        const producerInput = { action: 'produce', version: 'setl8-sign-rust-fixture-v1', evaluator_hex: signer.publicKey, case_id: caseId, format, kind, reason, priority_micro_lamports: priority };
        const produced = callRust(producerInput);
        const original = contextFromRust(produced, signer, loaded, runId);
        const originalBytes = original.request.message_base64;
        const originalHash = original.request.message_sha256;
        const record = await decide(store, original.request, { loaded, fixtureContext: original.context });
        requireThat(record.decision.status === 'fixture_approved', 'M2_RUST_MESSAGE_REFUSED');
        const signature = await signer.signApproved(store, record.identity, original.context, loaded);
        requireThat(record.request.message_base64 === originalBytes && store.get(record.identity).request.message_base64 === originalBytes && signature.message_hash === originalHash && verifySignature(original.request, signature), 'M2_EXACT_BYTES_CHANGED');
        const verifierInput = { action: 'verify', version: 'setl8-sign-rust-fixture-v1', original_message_base64: originalBytes, original_message_sha256: originalHash, returned_message_sha256: signature.message_hash, evaluator_hex: signer.publicKey, signature_hex: signature.signature };
        const verified = callRust(verifierInput);
        requireThat(verified.accepted && verified.hash_matches && verified.signature_valid && verified.recompiled === false, 'M2_RUST_SIGNATURE_REJECTED');
        const changedBytes = Buffer.from(originalBytes, 'base64');
        changedBytes[changedBytes.length - 1] ^= 1;
        const changedHash = sha256(changedBytes);
        const changedVerification = callRust({ ...verifierInput, original_message_base64: changedBytes.toString('base64'), original_message_sha256: changedHash, returned_message_sha256: changedHash });
        requireThat(changedVerification.hash_matches && !changedVerification.signature_valid && !changedVerification.accepted, 'M2_RUST_CHANGED_BYTE_ACCEPTED');
        const wrongHashVerification = callRust({ ...verifierInput, returned_message_sha256: '00'.repeat(32) });
        requireThat(wrongHashVerification.signature_valid && !wrongHashVerification.hash_matches && !wrongHashVerification.accepted, 'M2_RUST_WRONG_HASH_ACCEPTED');
        const retry = await decide(store, original.request, { loaded, fixtureContext: original.context });
        requireThat(retry.duplicate && (await signer.signApproved(store, retry.identity, original.context, loaded)).signature === signature.signature, 'M2_IDEMPOTENT_RETRY_FAILED');
        const negatives = {};
        negatives.message_substitution = await rejected(store, original, variant => alterMessage(variant, (bytes, parsed) => {
          const blockhashOffset = (parsed.format === 'v0' ? 1 : 0) + 4 + parsed.accounts.length * 32;
          requireThat(hex(bytes.subarray(blockhashOffset, blockhashOffset + 32)) === parsed.blockhash, 'M2_BLOCKHASH_SPAN');
          bytes[blockhashOffset] ^= 1;
        }), ++negativeId, 'BLOCKHASH_MISMATCH', loaded);
        negatives.payload_substitution = await rejected(store, original, variant => alterMessage(variant, (bytes, parsed) => { bytes[uniqueOffset(bytes, parsed.instructions.at(-1).data) + 12] ^= 1; }), ++negativeId, 'EXACT_PAYLOAD_MISMATCH', loaded);
        negatives.account_substitution = await rejected(store, original, variant => alterMessage(variant, (bytes, parsed) => {
          const application = parsed.instructions.at(-1);
          const dataSize = application.data.length / 2;
          const lengthWidth = dataSize < 128 ? 1 : 2;
          const indicesOffset = uniqueOffset(bytes, application.data) - lengthWidth - application.indices.length;
          requireThat(hex(bytes.subarray(indicesOffset, indicesOffset + application.indices.length)) === hex(application.indices), 'M2_ACCOUNT_SPAN');
          bytes[indicesOffset + 1] = application.indices[2];
        }), ++negativeId, 'ACCOUNT_RELATIONSHIP', loaded);
        negatives.incorrect_hash = await rejected(store, original, variant => { variant.request.message_sha256 = '00'.repeat(32); variant.context.fence.message_sha256 = variant.request.message_sha256; }, ++negativeId, 'MESSAGE_HASH_MISMATCH', loaded);
        if (format === 'v0') {
          negatives.lookup_substitution = await rejected(store, original, variant => {
            const table = variant.context.lookups[0];
            const data = Buffer.from(table.data_hex, 'hex');
            data[56] ^= 1;
            table.data_hex = data.toString('hex');
          }, ++negativeId, 'ACCOUNT_RELATIONSHIP', loaded);
        }
        const changedContext = clone(original.context);
        changedContext.origin.configuration_sha256 = '88'.repeat(32);
        negatives.identity_conflict = await expectConflict(() => decide(store, { ...original.request, holder: 'conflicting-holder' }, { loaded, fixtureContext: original.context }), 'IDENTITY_CONFLICT');
        negatives.context_conflict = await expectConflict(() => decide(store, original.request, { loaded, fixtureContext: changedContext }), 'IDENTITY_CONFLICT');
        negatives.context_release = await expectConflict(() => releaseFixtureSignature(store, record.identity, changedContext, loaded), 'POLICY_CONTEXT_CHANGED');
        const unavailable = operationalResponse(await decide(operational, original.request, { loaded, fixtureContext: original.context }));
        requireThat(unavailable.decision.status === 'unavailable' && unavailable.signature === null && unavailable.decision.reasons.includes('FENCING_AUTHORITY_UNAVAILABLE'), 'M2_OPERATIONAL_AUTHORITY_ENABLED');
        const artifactName = `case-${String(caseId).padStart(2, '0')}.json`;
        const artifactHash = writeArtifact(directory, artifactName, { synthetic: true, authority: 'disposable-synthetic-fixture-only', producer_input: producerInput, produced, request: original.request, context: original.context, decision: record.decision, fixture_signature: signature, rust_verification: verified, changed_byte_verification: changedVerification, wrong_hash_verification: wrongHashVerification, negatives, operational: unavailable });
        results.push({ case_id: caseId, format, kind, reason, priority_micro_lamports: priority, message_sha256: originalHash, message_size: Buffer.from(originalBytes, 'base64').length, transaction_size: produced.facts.transaction_size, loaded_accounts: record.decision.inspection.loadedCount, rust_signature_verified: true, idempotent_retry: true, negative_checks: Object.keys(negatives).length + 2, artifact: artifactName, artifact_sha256: artifactHash });
      } finally { signer.close(); }
    }
    requireThat(Date.now() - started < BOUNDS.runMs, 'M2_RUN_BOUND');
    const preservation = verifyPreservation();
    requireThat(before.original_manifest_sha256 === preservation.original_manifest_sha256, 'M2_PRESERVATION_MANIFEST_CHANGED');
    const summary = { version: 'setl8-sign-m2-results-v1', synthetic: true, authority: 'disposable-synthetic-fixture-only', producer: 'actual setl8_publisher::compile -> frozen Rust SDK', verifier: 'Rust ed25519-dalek 2.2.0 verify_strict over captured original bytes', javascript_compiler_used: false, recompiled_under_signature: false, cases: results, successful_cases: results.length, focused_rejection_checks: results.reduce((total, result) => total + result.negative_checks, 0), rust_verifications: results.length * 3, operational_signatures: 0, actual_chain_observations: 0, elapsed_ms: Date.now() - started, bounds: BOUNDS, fixture_store: store.verify(), operational_store: operational.verify(), preservation, dependency_files_verified: dependencies.files, sdk_evidence_hash: loaded.evidenceHash, build_binary_sha256: build.binary_sha256, artifacts_directory: directory };
    writeArtifact(directory, 'results.json', summary);
    return summary;
  } finally { store.close(); operational.close(); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  process.umask(0o077);
  try {
    requireThat(process.argv.length === 2, 'M2_CLI_ARGUMENTS');
    const result = await runBridge();
    console.log(JSON.stringify({ synthetic: true, successful_cases: result.successful_cases, focused_rejection_checks: result.focused_rejection_checks, rust_verifications: result.rust_verifications, m1_preserved: result.preservation.unchanged, results: resolve(result.artifacts_directory, 'results.json'), operational_signatures: 0 }));
  } catch (error) { console.error(JSON.stringify({ error: error.code ?? 'M2_BRIDGE_FAILED', synthetic: true, operational_signing: 'unavailable' })); process.exitCode = 1; }
}
