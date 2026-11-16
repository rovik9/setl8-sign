import { canonical, decimal, digestObject, exactFields, fixedHex, requireThat, validateRequest } from '../../src/core.mjs';
import { parseMessage } from '../../src/message.mjs';
import { REFERENCE } from '../preflight.mjs';
import { readFileSync } from 'node:fs';
const freeze=value=>{if(value&&typeof value==='object'){Object.values(value).forEach(freeze);Object.freeze(value);}return value;};
export const FIRST_RUN=freeze(JSON.parse(readFileSync(new URL('./first-run-policy.json',import.meta.url))));

export const PROFILE = Object.freeze({ version: 'p30-devnet-two-journal-semantic-v1', scope: 'devnet-rehearsal', actions: Object.freeze(['post_journal']), stages: Object.freeze(['Market', 'Close']), max_transactions: 2, max_unsigned_revisions_per_job: FIRST_RUN.max_unsigned_revisions_per_job, first_run_policy_sha256: digestObject(FIRST_RUN), fee_cap_lamports: '10000', run_fee_cap_lamports: '20000', rent_cap_lamports: '0', priority_micro_lamports: '0', max_context_age_ms: 15000, max_run_ms: 3600000, max_compute_units: 1400000, runtime_fingerprint: '27bfe9011f375831c59a45b8205b4e278c8c13fdde93155a5ba797dab292dd59', reference_sha256: digestObject(REFERENCE) });
export const PROFILE_HASH = digestObject(PROFILE);
export const REQUEST_FIELDS = ['version','run_id','stage','trusted_work_id','work_evidence_sha256','sign_request'];
const WORK_FIELDS = ['version','trusted_work_id','run_id','run_created_at_ms','run_expires_at_ms','stage','backend_instance','account','origin_sha256','account_state_sha256','work_id','attempt_id','holder','lease_epoch','lease_expires_at_ms','context_expires_at_ms','source_time_ns','fence_id','runtime_fingerprint','wallet_intent_sha256','verifier_evidence_sha256','canonical_state_sha256','compile_context','journal','compute_units','provenance'];
const OBSERVATION_FIELDS = ['version','provenance','commitment','slot','genesis_hex','lev_image_sha256','vault_image_sha256','config_hex','ruleset_hex','evaluator_hex','account','origin_sha256','account_state_sha256','head','message_sha256','blockhash_hex','blockhash_source_slot','valid_blockhash_hex','current_height','last_valid_block_height','fee_lamports','evaluator_rent_lamports','simulation_sha256'];
const DECODED_FIELDS = ['version','kind','candidate_sha256','account','application_data_hex','ordered_accounts','account_privileges','journal'];
const identifier = x => requireThat(typeof x === 'string' && /^[A-Za-z0-9._:-]{1,96}$/.test(x), 'INVALID_SCOPE_ID');
const digest = x => { fixedHex(x,32); requireThat(x !== '0'.repeat(64), 'EMPTY_EVIDENCE_DIGEST'); return x; };
function head(h) { exactFields(h,['sequence','hash']); decimal(h.sequence); fixedHex(h.hash,32); }
function journal(j) {
  exactFields(j,['raw_batch_hex','start','end']);
  requireThat(typeof j.raw_batch_hex === 'string' && /^(?:[0-9a-f]{2}){1,1232}$/.test(j.raw_batch_hex), 'CANONICAL_BATCH_BYTES');
  head(j.start); head(j.end);
  requireThat(decimal(j.end.sequence) > decimal(j.start.sequence), 'EMPTY_OR_REVERSED_JOURNAL');
}
function provenance(p,operator,source,now,fresh=true) {
  exactFields(p,['source_id','operator','evidence_sha256','observed_at_ms']);
  requireThat(p.operator === operator && p.source_id === source, 'ROLE_SOURCE_MISMATCH');
  digest(p.evidence_sha256);
  requireThat(Number.isSafeInteger(p.observed_at_ms) && p.observed_at_ms>=0 && p.observed_at_ms <= now && (!fresh||now - p.observed_at_ms <= PROFILE.max_context_age_ms), 'STALE_OR_FUTURE_EVIDENCE');
}
export function validateEnvelope(input) {
  exactFields(input,REQUEST_FIELDS);
  requireThat(input.version === 'p30-devnet-journal-prepare-v1', 'PREPARE_VERSION');
  fixedHex(input.run_id,32);
  requireThat(PROFILE.stages.includes(input.stage), 'STAGE_OUT_OF_SCOPE');
  digest(input.trusted_work_id);
  digest(input.work_evidence_sha256);
  const validated = validateRequest(input.sign_request);
  requireThat(validated.messageHash === validated.request.message_sha256, 'MESSAGE_HASH_MISMATCH');
  return validated;
}

// bindings/adapters are trusted bootstrap dependencies, never JSON request fields.
// This function has no I/O and can be reviewed/tested before candidate approval.
export function inspectJournal(input, work, observations, decoded, bindings, now) {
  const validated = validateEnvelope(input);
  requireThat(Number.isSafeInteger(now), 'CLOCK_INVALID');
  requireThat(Buffer.byteLength(canonical({input,work,observations,decoded})) <= 65536, 'CONTEXT_BOUND');
  exactFields(bindings,['candidate_sha256','backend_source_id','solana_source_id','onfinality_source_id','evidence_mode']);
  digest(bindings.candidate_sha256);
  requireThat(['offline-fixture','reviewed-adapters'].includes(bindings.evidence_mode), 'EVIDENCE_MODE');
  const request = validated.request;
  exactFields(work,WORK_FIELDS,['account_binding','intent','canonical_job_sha256','source_policy_sha256']);
  requireThat(work.version === 'p30-trusted-prepared-work-v1', 'TRUSTED_WORK_VERSION');
  requireThat(work.run_id === input.run_id && work.stage === input.stage && work.trusted_work_id === input.trusted_work_id, 'WORK_REFERENCE_MISMATCH');
  for (const field of ['backend_instance','account','work_id','attempt_id','holder','lease_epoch']) requireThat(work[field] === request[field], 'PREPARED_FENCE_MISMATCH');
  for(const field of ['origin_sha256','account_state_sha256','fence_id','wallet_intent_sha256','verifier_evidence_sha256','canonical_state_sha256']) digest(work[field]);
  requireThat(work.account !== REFERENCE.excluded_owner_claimed_completed_account_hex, 'COMPLETED_A1_EXCLUDED');
  requireThat(work.runtime_fingerprint === PROFILE.runtime_fingerprint, 'CANONICAL_RUNTIME_MISMATCH');
  requireThat(Number.isSafeInteger(work.run_created_at_ms) && Number.isSafeInteger(work.run_expires_at_ms) && Number.isSafeInteger(work.lease_expires_at_ms) && work.run_created_at_ms <= now && now < work.run_expires_at_ms && now < work.lease_expires_at_ms && work.run_expires_at_ms - work.run_created_at_ms <= PROFILE.max_run_ms, 'RUN_OR_LEASE_EXPIRED');
  provenance(work.provenance,'backend',bindings.backend_source_id,now,false);
  requireThat(work.provenance.evidence_sha256===input.work_evidence_sha256,'WORK_EVIDENCE_MISMATCH');
  requireThat(Number.isSafeInteger(work.context_expires_at_ms)&&now<work.context_expires_at_ms,'CONTEXT_EXPIRED');
  journal(work.journal);
  requireThat(Number.isSafeInteger(work.compute_units) && work.compute_units > 0 && work.compute_units <= PROFILE.max_compute_units, 'COMPUTE_UNITS');
  const parsed = parseMessage(validated.message);
  requireThat(parsed.format === 'legacy' && parsed.complete && parsed.lookups.length === 0, 'FORMAT_OUT_OF_SCOPE');
  requireThat(parsed.requiredSignatures === 1 && parsed.accounts[0].address === REFERENCE.evaluator_hex, 'FIXED_EVALUATOR_REQUIRED');
  requireThat(parsed.instructions.length === 2 || parsed.instructions.length === 3, 'EXTRA_INSTRUCTION');
  const compute = parsed.instructions[0];
  requireThat(parsed.accounts[compute.programIndex].address === REFERENCE.compute_program_hex && compute.indices.length === 0 && /^02[0-9a-f]{8}$/.test(compute.data) && Buffer.from(compute.data,'hex').readUInt32LE(1) === work.compute_units, 'COMPUTE_INSTRUCTION_MISMATCH');
  if(parsed.instructions.length === 3) {
    const price = parsed.instructions[1];
    requireThat(parsed.accounts[price.programIndex].address === REFERENCE.compute_program_hex && price.indices.length === 0 && price.data === '03'+'0'.repeat(16), 'PRIORITY_FEE_NOT_ZERO');
  }
  const application = parsed.instructions.at(-1);
  requireThat(parsed.accounts[application.programIndex].address === REFERENCE.lev.address_hex, 'FIXED_LEV_REQUIRED');
  exactFields(decoded,DECODED_FIELDS);
  requireThat(decoded.version === 'p30-decoded-post-journal-v1' && decoded.kind === 'post_journal', 'JOURNAL_ONLY');
  requireThat(decoded.candidate_sha256 === bindings.candidate_sha256 && decoded.account === request.account, 'DECODER_IDENTITY_MISMATCH');
  requireThat(decoded.application_data_hex === application.data, 'DECODER_EXACT_BYTES');
  journal(decoded.journal);
  requireThat(canonical(decoded.journal) === canonical(work.journal), 'CANONICAL_BATCH_MISMATCH');
  requireThat(Array.isArray(decoded.ordered_accounts) && canonical(decoded.ordered_accounts) === canonical(application.indices.map(i=>parsed.accounts[i].address)), 'ORDERED_ACCOUNTS_MISMATCH');
  requireThat(Array.isArray(decoded.account_privileges) && decoded.account_privileges.length === parsed.accounts.length, 'PRIVILEGES_MISMATCH');
  const expected = new Map();
  for(const a of decoded.account_privileges) {
    exactFields(a,['address','signer','writable']); fixedHex(a.address,32);
    requireThat(typeof a.signer === 'boolean' && typeof a.writable === 'boolean' && !expected.has(a.address),'PRIVILEGES_MISMATCH');
    expected.set(a.address,a);
  }
  for(const a of parsed.accounts) requireThat(expected.has(a.address) && expected.get(a.address).signer === a.signer && expected.get(a.address).writable === a.writable,'PRIVILEGES_MISMATCH');
  const used = new Set([0,...parsed.instructions.flatMap(ix=>[ix.programIndex,...ix.indices])]);
  requireThat(used.size === parsed.accounts.length,'UNUSED_ACCOUNT');
  for(const address of [REFERENCE.config_hex,REFERENCE.ruleset_hex]) requireThat(parsed.accounts.some(a=>a.address===address && !a.signer && !a.writable),'CONFIG_PRIVILEGES');
  requireThat(parsed.accounts.some(a=>a.address===request.account && !a.signer && a.writable),'ACCOUNT_PRIVILEGES');
  requireThat(Array.isArray(observations) && observations.length === 2,'TWO_OPERATORS_REQUIRED');
  const operators = ['solana','onfinality'];
  for(let i=0;i<2;i++) {
    const o=observations[i]; exactFields(o,OBSERVATION_FIELDS,['sdk_snapshots']);
    requireThat(o.version === 'p30-journal-observation-v1' && o.commitment === 'finalized','OBSERVATION_PROFILE');
    provenance(o.provenance,operators[i],bindings[operators[i]+'_source_id'],now);
    requireThat(decimal(o.slot)>=decimal(o.blockhash_source_slot),'MIN_CONTEXT_SLOT_FLOOR');
    requireThat(o.genesis_hex === REFERENCE.genesis_hex && o.lev_image_sha256 === REFERENCE.lev.image_sha256 && o.vault_image_sha256 === REFERENCE.vault.image_sha256,'DEPLOYMENT_IDENTITY_MISMATCH');
    requireThat(o.config_hex === REFERENCE.config_hex && o.ruleset_hex === REFERENCE.ruleset_hex && o.evaluator_hex === REFERENCE.evaluator_hex,'CONFIG_EVALUATOR_MISMATCH');
    requireThat(o.account === request.account && o.account_state_sha256 === work.account_state_sha256 && o.origin_sha256 === work.origin_sha256 && canonical(o.head) === canonical(work.journal.start),'OBSERVED_ACCOUNT_HEAD_MISMATCH');
    requireThat(o.message_sha256 === validated.messageHash && o.blockhash_hex === parsed.blockhash && o.valid_blockhash_hex === parsed.blockhash && o.last_valid_block_height === request.last_valid_block_height && decimal(o.current_height) <= decimal(o.last_valid_block_height),'BLOCKHASH_INVALID_OR_EXPIRED');
    requireThat(decimal(o.fee_lamports) <= BigInt(PROFILE.fee_cap_lamports) && o.evaluator_rent_lamports === '0','FEE_OR_RENT_CAP');
    digest(o.simulation_sha256);
  }
  requireThat(observations[0].fee_lamports === observations[1].fee_lamports,'OPERATOR_FEE_DISAGREEMENT');
  // Context includes the first source evidence. Stable binding excludes observation
  // timestamps so a fresh recheck can recover the same immutable reservation.
  const binding = {input,work,candidate_sha256:bindings.candidate_sha256,policy_sha256:PROFILE_HASH};
  const context = {scope:PROFILE.scope,binding,observations,decoded,evidence_mode:bindings.evidence_mode};
  const decision = {version:'p30-journal-reservation-v1',status:'unavailable',reasons:['OPERATIONAL_RELEASE_NOT_ACTIVE'],message_sha256:validated.messageHash,context_sha256:digestObject(context),policy_version:PROFILE.version,policy_sha256:PROFILE_HASH,authority:'none',signing_enabled:false,policy_eligibility:'eligible',decoded_action:'post_journal'};
  // Backend provenance is fresh but its changing timestamp is not a work mutation.
  const stableWork={...work,provenance:{...work.provenance,observed_at_ms:0}};
  const binding_hash=digestObject({...binding,work:stableWork});
  return {validated,context,decision,binding_hash,work,parsed,now};
}
