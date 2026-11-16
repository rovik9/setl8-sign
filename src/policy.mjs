import { POLICY, POLICY_HASH, SignerError, canonical, decimal, digestObject, exactFields, fixedHex, hex, requireThat, sha256 } from './core.mjs';
import { parseMessage, resolveAccounts } from './message.mjs';

export const COMPUTE_PROGRAM = 'ComputeBudget111111111111111111111111111111';

export function unavailableContext(loaded = null) {
  return { kind: 'unavailable-v1', reviewed_release: false, authenticated_backend: false, chain_adapter: false, fencing_adapter: false, sdk_evidence_hash: loaded?.evidenceHash ?? null };
}

export function fixtureConfig(sdk, context) {
  return sdk.createDevelopmentConfig({ interfaceId: context.profile.interface_id, cluster: context.profile.cluster, genesisHash: Buffer.from(context.profile.genesis_hash, 'hex'), levProgramId: new sdk.PublicKey(context.profile.lev_program), vaultProgramId: new sdk.PublicKey(context.profile.vault_program) });
}

function inspectSourceSurface(parsed, sdk) {
  const computeAddress = hex(new sdk.PublicKey(COMPUTE_PROGRAM).toBytes());
  const levAddress = hex(new sdk.PublicKey(sdk.protocol.levProgramId).toBytes());
  const instructions = parsed.instructions;
  requireThat(instructions.length === 2 || instructions.length === 3, 'INSTRUCTION_ALLOWLIST');
  const compute = instructions[0];
  requireThat(parsed.accounts[compute.programIndex].address === computeAddress && compute.indices.length === 0 && /^02[0-9a-f]{8}$/.test(compute.data), 'COMPUTE_INSTRUCTION');
  const units = Buffer.from(compute.data, 'hex').readUInt32LE(1);
  requireThat(units >= 1 && units <= POLICY.maxCompute, 'COMPUTE_LIMIT');
  let price = null;
  if (instructions.length === 3) {
    const fee = instructions[1];
    requireThat(parsed.accounts[fee.programIndex].address === computeAddress && fee.indices.length === 0 && /^03[0-9a-f]{16}$/.test(fee.data), 'FEE_INSTRUCTION');
    price = Buffer.from(fee.data, 'hex').readBigUInt64LE(1).toString();
  }
  const application = instructions.at(-1);
  requireThat(parsed.accounts[application.programIndex].address === levAddress, 'PROGRAM_SUBSTITUTION');
  const data = Buffer.from(application.data, 'hex');
  const discriminator = data.subarray(0, 8).toString('hex');
  const kind = discriminator === 'd6b69a0bef37aeb5' ? 'post_journal' : discriminator === 'bf4d14dbfcc56495' ? 'report_fail' : null;
  requireThat(kind && data.length >= 12, 'INSTRUCTION_ALLOWLIST');
  const length = data.readUInt32LE(8);
  requireThat(data.length === 12 + length + (kind === 'report_fail' ? 1 : 0), 'INSTRUCTION_TRAILING_OR_TRUNCATED');
  if (kind === 'report_fail') requireThat(data.at(-1) === 0 || data.at(-1) === 1, 'FAIL_REASON_MISMATCH');
  const payload = data.subarray(12, 12 + length);
  const batch = sdk.decodeJournalBatch(payload);
  requireThat(parsed.requiredSignatures === 1, 'SIGNER_MISMATCH');
  return { ...parsed, source_surface: { application: kind, payload_sha256: sha256(payload), first_sequence: batch.firstSeq.toString(), previous_hash: hex(batch.prevHash), event_count: batch.events.length, proof_count: batch.proofs.length, compute_units: units, priority_micro_lamports: price, account_relationships: 'requires-independent-trusted-context' } };
}

function validateContext(context, loaded, request, now) {
  exactFields(context, ['kind', 'run_id', 'profile', 'origin', 'job', 'chain', 'fence', 'fee', 'lookups']);
  requireThat(context.kind === 'synthetic-fixture-v1' && /^[a-f0-9-]{36}$/.test(context.run_id), 'SYNTHETIC_CONTEXT_REQUIRED');
  const profile = context.profile;
  exactFields(profile, ['interface_id', 'sdk_version', 'runtime', 'genesis_hash', 'cluster', 'lev_program', 'vault_program', 'sdk_evidence_hash']);
  requireThat(profile.interface_id === POLICY.profile && profile.sdk_version === POLICY.sdk && profile.runtime === POLICY.runtime && profile.sdk_evidence_hash === loaded.evidenceHash, 'PROFILE_MISMATCH');
  fixedHex(profile.genesis_hash, 32);
  const origin = context.origin;
  exactFields(origin, ['account', 'evaluator', 'trader', 'challenge_id', 'ruleset_version', 'configuration_sha256', 'provenance']);
  fixedHex(origin.account, 32);
  fixedHex(origin.evaluator, 32);
  fixedHex(origin.trader, 32);
  fixedHex(origin.configuration_sha256, 32);
  decimal(origin.challenge_id);
  requireThat(Number.isSafeInteger(origin.ruleset_version) && origin.ruleset_version >= 0 && origin.ruleset_version <= 65535, 'RULESET_VERSION');
  requireThat(origin.account === request.account, 'ORIGIN_ACCOUNT_MISMATCH');
  const chain = context.chain;
  exactFields(chain, ['sequence', 'previous_hash', 'blockhash', 'current_height', 'last_valid_block_height', 'observed_at_ms', 'valid_until_ms', 'provenance']);
  decimal(chain.sequence);
  fixedHex(chain.previous_hash, 32);
  fixedHex(chain.blockhash, 32);
  requireThat(decimal(chain.current_height) <= decimal(chain.last_valid_block_height) && chain.last_valid_block_height === request.last_valid_block_height, 'BLOCKHASH_EXPIRED_OR_MISMATCH');
  requireThat(Number.isSafeInteger(now) && Number.isSafeInteger(chain.observed_at_ms) && Number.isSafeInteger(chain.valid_until_ms) && chain.observed_at_ms <= now && now < chain.valid_until_ms && chain.valid_until_ms - chain.observed_at_ms <= 60000, 'CHAIN_EVIDENCE_STALE');
  const fence = context.fence;
  exactFields(fence, ['backend_instance', 'account', 'work_id', 'attempt_id', 'lease_epoch', 'holder', 'message_sha256', 'expires_ms', 'provenance']);
  for (const name of ['backend_instance', 'account', 'work_id', 'attempt_id', 'lease_epoch', 'holder', 'message_sha256']) requireThat(fence[name] === request[name], 'PREPARED_ATTEMPT_OR_FENCE_MISMATCH');
  requireThat(Number.isSafeInteger(fence.expires_ms) && now < fence.expires_ms && fence.expires_ms <= chain.valid_until_ms, 'LEASE_EXPIRED');
  for (const source of [origin, chain, fence]) requireThat(source.provenance === `fixture:${context.run_id}`, 'TRUST_SOURCE_UNAVAILABLE');
  const job = context.job;
  exactFields(job, ['kind', 'reason', 'payload_hex', 'markets', 'cu_limit', 'format', 'ending_sequence', 'ending_hash']);
  requireThat(['PostJournal', 'ReportFail'].includes(job.kind) && (job.kind === 'PostJournal' ? job.reason === null : job.reason === 0 || job.reason === 1), 'JOB_KIND');
  requireThat(typeof job.payload_hex === 'string' && job.payload_hex.length > 0 && job.payload_hex.length <= 2464 && /^(?:[0-9a-f]{2})+$/.test(job.payload_hex), 'JOB_PAYLOAD');
  requireThat(Array.isArray(job.markets) && job.markets.length <= 8 && job.markets.every((value, index) => Number.isSafeInteger(value) && value >= 0 && value <= 65535 && (index === 0 || value > job.markets[index - 1])), 'JOB_MARKETS');
  requireThat(decimal(job.cu_limit) >= 1n && BigInt(job.cu_limit) <= BigInt(POLICY.maxCompute), 'COMPUTE_LIMIT');
  requireThat(['legacy', 'v0'].includes(job.format), 'JOB_FORMAT');
  decimal(job.ending_sequence);
  fixedHex(job.ending_hash, 32);
  exactFields(context.fee, ['priority_micro_lamports', 'base_fee_lamports', 'max_priority_fee_lamports', 'max_total_fee_lamports']);
  if (context.fee.priority_micro_lamports !== null) decimal(context.fee.priority_micro_lamports);
  for (const name of ['base_fee_lamports', 'max_priority_fee_lamports', 'max_total_fee_lamports']) decimal(context.fee[name]);
  requireThat(Array.isArray(context.lookups) && context.lookups.length <= 4, 'LOOKUP_LIMIT');
  return fixtureConfig(loaded.sdk, context);
}

async function inspectAllowed(parsed, context, loaded, request, now) {
  const { sdk } = loaded;
  const config = validateContext(context, loaded, request, now);
  const tables = context.lookups.map(table => {
    exactFields(table, ['address', 'owner', 'data_hex', 'observed_slot', 'provenance']);
    fixedHex(table.address, 32);
    fixedHex(table.owner, 32);
    requireThat(table.provenance === `fixture:${context.run_id}`, 'LOOKUP_TRUST_UNAVAILABLE');
    requireThat(typeof table.data_hex === 'string' && table.data_hex.length <= 16500 && /^(?:[0-9a-f]{2})+$/.test(table.data_hex), 'LOOKUP_DATA');
    const decoded = sdk.decodeLookupTable({ address: new sdk.PublicKey(Buffer.from(table.address, 'hex')), owner: new sdk.PublicKey(Buffer.from(table.owner, 'hex')), data: Buffer.from(table.data_hex, 'hex'), observedSlot: table.observed_slot });
    return { address: table.address, addresses: decoded.state.addresses.map(address => hex(address.toBytes())) };
  });
  requireThat(new Set(tables.map(table => table.address)).size === tables.length, 'DUPLICATE_LOOKUP');
  const resolved = resolveAccounts(parsed, tables);
  requireThat(resolved.blockhash === context.chain.blockhash, 'BLOCKHASH_MISMATCH');
  requireThat(resolved.format === context.job.format && (resolved.format !== 'v0' || resolved.lookups.length > 0), 'TRANSACTION_FORMAT_MISMATCH');
  requireThat(resolved.requiredSignatures === 1 && resolved.accounts[0].address === context.origin.evaluator, 'SIGNER_MISMATCH');
  const instructions = resolved.instructions;
  const computeAddress = hex(new sdk.PublicKey(COMPUTE_PROGRAM).toBytes());
  const compute = instructions[0];
  requireThat(resolved.accounts[compute.programIndex].address === computeAddress && compute.indices.length === 0 && /^02[0-9a-f]{8}$/.test(compute.data), 'COMPUTE_INSTRUCTION');
  const units = Buffer.from(compute.data, 'hex').readUInt32LE(1);
  requireThat(BigInt(units) === BigInt(context.job.cu_limit), 'COMPUTE_LIMIT_MISMATCH');
  const hasPrice = context.fee.priority_micro_lamports !== null;
  requireThat(instructions.length === (hasPrice ? 3 : 2), 'INSTRUCTION_ALLOWLIST');
  let price = 0n;
  if (hasPrice) {
    const fee = instructions[1];
    requireThat(resolved.accounts[fee.programIndex].address === computeAddress && fee.indices.length === 0 && /^03[0-9a-f]{16}$/.test(fee.data), 'FEE_INSTRUCTION');
    price = Buffer.from(fee.data, 'hex').readBigUInt64LE(1);
    requireThat(price === BigInt(context.fee.priority_micro_lamports), 'FEE_MISMATCH');
  }
  const priorityFee = (price * BigInt(units) + 999999n) / 1000000n;
  requireThat(priorityFee <= BigInt(context.fee.max_priority_fee_lamports) && priorityFee + BigInt(context.fee.base_fee_lamports) <= BigInt(context.fee.max_total_fee_lamports), 'FEE_BUDGET');
  const application = instructions.at(-1);
  requireThat(resolved.accounts[application.programIndex].address === hex(config.levProgramId.toBytes()), 'PROGRAM_SUBSTITUTION');
  const decoded = sdk.levBindings.decodeInstruction(config, config.levProgramId, Buffer.from(application.data, 'hex'));
  requireThat(['post_journal', 'report_fail'].includes(decoded.kind), 'INSTRUCTION_ALLOWLIST');
  requireThat(decoded.kind === (context.job.kind === 'PostJournal' ? 'post_journal' : 'report_fail'), 'JOB_KIND_MISMATCH');
  if (decoded.kind === 'report_fail') requireThat(decoded.args.reason === context.job.reason, 'FAIL_REASON_MISMATCH');
  const payload = decoded.args.batchBytes;
  requireThat(hex(payload) === context.job.payload_hex, 'EXACT_PAYLOAD_MISMATCH');
  const batch = sdk.decodeJournalBatch(payload);
  requireThat(batch.firstSeq === BigInt(context.chain.sequence) + 1n && hex(batch.prevHash) === context.chain.previous_hash, 'JOURNAL_PRECONDITION');
  const endingSequence = batch.firstSeq + BigInt(batch.events.length) - 1n;
  requireThat(endingSequence <= (1n << 64n) - 1n && endingSequence === BigInt(context.job.ending_sequence), 'JOURNAL_SEQUENCE');
  let endingHash = batch.prevHash;
  for (const [index, event] of batch.events.entries()) {
    const proof = 'proof' in event && event.proof !== 255 ? batch.proofs[event.proof] : undefined;
    endingHash = await sdk.journalNextHash(endingHash, batch.firstSeq + BigInt(index), event, proof);
  }
  requireThat(hex(endingHash) === context.job.ending_hash, 'JOURNAL_ENDING_HASH');
  const accounts = { evaluator: new sdk.PublicKey(Buffer.from(context.origin.evaluator, 'hex')), trader: new sdk.PublicKey(Buffer.from(context.origin.trader, 'hex')), challengeId: BigInt(context.origin.challenge_id), rulesetVersion: context.origin.ruleset_version };
  requireThat(hex(sdk.deriveTradingAccount(config, accounts.trader, accounts.challengeId)[0].toBytes()) === request.account, 'TRADING_ACCOUNT_PDA');
  const plan = sdk.buildEvaluatorBatchPlan(config, accounts, { kind: context.job.kind, ...(context.job.reason === null ? {} : { reason: context.job.reason }), batchBytes: payload, markets: context.job.markets, cuLimit: BigInt(context.job.cu_limit), txFormat: context.job.format === 'legacy' ? 'Legacy' : 'V0Lookup' });
  const expected = plan.instructions[1];
  requireThat(application.indices.length === expected.keys.length, 'ACCOUNT_ALLOWLIST');
  const privileges = new Map([[computeAddress, { signer: false, writable: false }], [hex(config.levProgramId.toBytes()), { signer: false, writable: false }]]);
  expected.keys.forEach((meta, index) => {
    const address = hex(meta.pubkey.toBytes());
    requireThat(resolved.accounts[application.indices[index]].address === address, 'ACCOUNT_RELATIONSHIP');
    const previous = privileges.get(address);
    privileges.set(address, { signer: meta.isSigner || Boolean(previous?.signer), writable: meta.isWritable || Boolean(previous?.writable) });
  });
  requireThat(resolved.accounts.length === privileges.size, 'SURPLUS_ACCOUNT');
  for (const account of resolved.accounts) {
    const privilege = privileges.get(account.address);
    requireThat(privilege && account.signer === privilege.signer && account.writable === privilege.writable, 'ACCOUNT_PRIVILEGES');
  }
  return { ...resolved, application: decoded.kind, payload_sha256: sha256(payload), first_sequence: batch.firstSeq.toString(), ending_sequence: endingSequence.toString(), ending_hash: hex(endingHash), compute_units: units, priority_fee_lamports: priorityFee.toString() };
}

export async function evaluate(validated, context, loaded, { fixture = false, now = Date.now() } = {}) {
  let inspection = null;
  const reasons = [];
  if (validated.messageHash !== validated.request.message_sha256) reasons.push('MESSAGE_HASH_MISMATCH');
  try { inspection = parseMessage(validated.message); } catch (error) { reasons.push(error instanceof SignerError ? error.code : 'MESSAGE_PARSE_FAILED'); }
  if (inspection && loaded) {
    try { inspection = inspectSourceSurface(inspection, loaded.sdk); } catch (error) { reasons.push(error instanceof SignerError ? error.code : 'SDK_SOURCE_DECODE_REJECTED'); }
  } else if (!loaded) reasons.push('SDK_ADAPTER_UNAVAILABLE');
  if (!fixture) {
    if (inspection?.loadedCount) reasons.push('TRUSTED_LOOKUP_EVIDENCE_UNAVAILABLE');
    reasons.push('REVIEWED_RELEASE_UNAVAILABLE', 'AUTHENTICATED_BACKEND_UNAVAILABLE', 'TRUSTED_CHAIN_EVIDENCE_UNAVAILABLE', 'FENCING_AUTHORITY_UNAVAILABLE', 'PRODUCTION_CUSTODY_UNAVAILABLE');
  } else if (inspection && reasons.length === 0) {
    try { inspection = await inspectAllowed(inspection, context, loaded, validated.request, now); } catch (error) { reasons.push(error instanceof SignerError ? error.code : 'SDK_OR_CONTEXT_REJECTED'); }
  }
  return JSON.parse(canonical({ version: 'setl8-sign-decision-v1', status: reasons.length ? (fixture ? 'refused' : 'unavailable') : 'fixture_approved', reasons, message_sha256: validated.messageHash, context_sha256: digestObject(context), policy_version: POLICY.version, policy_sha256: POLICY_HASH, inspection, authority: fixture ? 'disposable-synthetic-fixture-only' : 'none', signing_enabled: false }));
}
