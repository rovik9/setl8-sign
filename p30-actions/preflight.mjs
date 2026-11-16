import { readFileSync } from 'node:fs';
import { canonical, decimal, digestObject, exactFields, fixedHex, requireThat, sha256, SignerError, validateRequest } from '../src/core.mjs';
import { parseMessage } from '../src/message.mjs';

function deepFreeze(value) {
  if (value && typeof value === 'object') { Object.values(value).forEach(deepFreeze); Object.freeze(value); }
  return value;
}

export const REFERENCE = deepFreeze(JSON.parse(readFileSync(new URL('./public-reference.json', import.meta.url))));
export const DRAFT = deepFreeze({ version: 'p30-finite-action-review-v1', review_only: true, max_actions: 3, max_journal_batches: 2, max_phase_actions: 1, max_fee_lamports: '10000', max_run_fee_lamports: '30000', max_rent_lamports: '0', priority_micro_lamports: '0', max_evidence_ms: 15000, max_context_bytes: 16384, max_compute_units: 1400000, permitted_formats: ['legacy'], source_manifest_sha256: REFERENCE.source_sha256 });
export const PURPOSES = Object.freeze({ post_journal: 'Exact canonical journal batch for the one-account reviewed Market/Close work', report_fail: 'Exact canonical failure batch and reason for the current account state', confirm_pass: 'Operator-reviewed confirmation tied to the current canonical pass request and journal head', reject_pass: 'Operator-reviewed rejection tied to that same current request and explicit verdict evidence' });
export const BLOCKERS = Object.freeze(['P30_ACTION_DECODER_NOT_CONNECTED', 'CANONICAL_ACTION_STATE_NOT_CONNECTED', 'INDEPENDENT_IDENTITY_OBSERVER_NOT_CONNECTED', 'FINITE_RUN_FENCED_RESERVATION_NOT_CONNECTED', 'AUTHORITY_USE_NOT_AUTHORIZED']);
export const DRAFT_HASH = digestObject(DRAFT);

function inspectBindings(parsed, plan, observation, request, now) {
  exactFields(plan, ['scope_id', 'account', 'purpose_claim', 'action_ordinal', 'compute_units', 'instruction_sha256', 'ordered_accounts', 'account_privileges', 'expected_sequence', 'expected_previous_hash', 'fee_cap_lamports', 'run_fee_cap_lamports', 'rent_cap_lamports']);
  exactFields(observation, ['kind', 'cluster', 'genesis_hex', 'lev_image_sha256', 'vault_image_sha256', 'config_hex', 'ruleset_hex', 'evaluator_hex', 'account', 'sequence', 'previous_hash', 'blockhash', 'current_height', 'last_valid_block_height', 'observed_at_ms', 'valid_until_ms', 'fee_lamports', 'rent_lamports', 'prior_run_fee_lamports']);
  requireThat(observation.kind === 'synthetic-review-fixture', 'REAL_AUTHORITY_CONTEXT_UNSUPPORTED');
  requireThat(typeof plan.scope_id === 'string' && /^[A-Za-z0-9._:-]{1,96}$/.test(plan.scope_id), 'INVALID_SCOPE');
  fixedHex(plan.account, 32);
  requireThat(plan.account !== REFERENCE.excluded_owner_claimed_completed_account_hex, 'OWNER_CLAIMED_COMPLETED_ACCOUNT_EXCLUDED');
  requireThat(Object.hasOwn(PURPOSES, plan.purpose_claim), 'PURPOSE_OUT_OF_SCOPE');
  requireThat(Number.isSafeInteger(plan.action_ordinal) && plan.action_ordinal >= 0 && plan.action_ordinal < DRAFT.max_actions, 'FINITE_ACTION_BOUND');
  requireThat(plan.account === request.account && observation.account === request.account, 'ONE_ACCOUNT_SCOPE_MISMATCH');
  requireThat(observation.cluster === 'devnet' && observation.genesis_hex === REFERENCE.genesis_hex, 'GENESIS_IDENTITY_MISMATCH');
  requireThat(observation.lev_image_sha256 === REFERENCE.lev.image_sha256 && observation.vault_image_sha256 === REFERENCE.vault.image_sha256, 'PROGRAM_IMAGE_MISMATCH');
  requireThat(observation.config_hex === REFERENCE.config_hex && observation.ruleset_hex === REFERENCE.ruleset_hex, 'CONFIG_IDENTITY_MISMATCH');
  requireThat(observation.evaluator_hex === REFERENCE.evaluator_hex && parsed.requiredSignatures === 1 && parsed.accounts[0].address === REFERENCE.evaluator_hex, 'CONFIGURED_EVALUATOR_MISMATCH');
  requireThat(Number.isSafeInteger(now) && Number.isSafeInteger(observation.observed_at_ms) && Number.isSafeInteger(observation.valid_until_ms) && observation.observed_at_ms <= now && now < observation.valid_until_ms && observation.valid_until_ms - observation.observed_at_ms <= DRAFT.max_evidence_ms, 'FRESH_CONTEXT_REQUIRED');
  requireThat(decimal(observation.sequence) === decimal(plan.expected_sequence) && fixedHex(observation.previous_hash, 32) === fixedHex(plan.expected_previous_hash, 32), 'JOURNAL_HEAD_MISMATCH');
  requireThat(parsed.blockhash === fixedHex(observation.blockhash, 32) && decimal(observation.current_height) <= decimal(observation.last_valid_block_height) && observation.last_valid_block_height === request.last_valid_block_height, 'BLOCKHASH_EVIDENCE_MISMATCH');
  requireThat(plan.fee_cap_lamports === DRAFT.max_fee_lamports && plan.run_fee_cap_lamports === DRAFT.max_run_fee_lamports && plan.rent_cap_lamports === DRAFT.max_rent_lamports, 'DRAFT_CAP_RELAXATION');
  requireThat(decimal(observation.fee_lamports) <= BigInt(DRAFT.max_fee_lamports) && decimal(observation.rent_lamports) === 0n && decimal(observation.prior_run_fee_lamports) + BigInt(observation.fee_lamports) <= BigInt(DRAFT.max_run_fee_lamports), 'FEE_OR_RENT_CAP');
  requireThat(parsed.format === 'legacy' && parsed.complete && parsed.lookups.length === 0, 'LOOKUP_PROFILE_UNREVIEWED');
  requireThat(parsed.instructions.length === 2 || parsed.instructions.length === 3, 'INSTRUCTION_COUNT');
  const [budget] = parsed.instructions;
  requireThat(budget.indices.length === 0 && budget.data.length === 10 && budget.data.startsWith('02'), 'COMPUTE_INSTRUCTION');
  requireThat(parsed.accounts[budget.programIndex].address === REFERENCE.compute_program_hex && plan.account_privileges.compute_program === REFERENCE.compute_program_hex, 'COMPUTE_PROGRAM_MISMATCH');
  const computeUnits = Buffer.from(budget.data, 'hex').readUInt32LE(1);
  requireThat(Number.isSafeInteger(plan.compute_units) && computeUnits === plan.compute_units && computeUnits >= 1 && computeUnits <= DRAFT.max_compute_units, 'COMPUTE_LIMIT_MISMATCH');
  if (parsed.instructions.length === 3) {
    const price = parsed.instructions[1];
    requireThat(price.indices.length === 0 && /^03[0-9a-f]{16}$/.test(price.data) && parsed.accounts[price.programIndex].address === plan.account_privileges.compute_program && Buffer.from(price.data, 'hex').readBigUInt64LE(1) === 0n, 'PRIORITY_PRICE_NOT_ZERO');
  }
  const application = parsed.instructions.at(-1);
  requireThat(parsed.accounts[application.programIndex].address === REFERENCE.lev.address_hex, 'LEV_PROGRAM_MISMATCH');
  requireThat(sha256(Buffer.from(application.data, 'hex')) === fixedHex(plan.instruction_sha256, 32), 'EXACT_INSTRUCTION_MISMATCH');
  requireThat(Array.isArray(plan.ordered_accounts) && plan.ordered_accounts.length <= 24 && canonical(application.indices.map(index => parsed.accounts[index].address)) === canonical(plan.ordered_accounts), 'ORDERED_ACCOUNT_MISMATCH');
  exactFields(plan.account_privileges, ['compute_program', 'accounts']);
  fixedHex(plan.account_privileges.compute_program, 32);
  requireThat(Array.isArray(plan.account_privileges.accounts) && plan.account_privileges.accounts.length === parsed.accounts.length, 'ACCOUNT_SET_MISMATCH');
  const expected = new Map();
  for (const account of plan.account_privileges.accounts) {
    exactFields(account, ['address', 'signer', 'writable']);
    fixedHex(account.address, 32);
    requireThat(typeof account.signer === 'boolean' && typeof account.writable === 'boolean' && !expected.has(account.address), 'EXPECTED_PRIVILEGES_INVALID');
    expected.set(account.address, account);
  }
  for (const account of parsed.accounts) {
    const wanted = expected.get(account.address);
    requireThat(wanted && wanted.signer === account.signer && wanted.writable === account.writable, 'ACCOUNT_PRIVILEGE_MISMATCH');
    if (account.address === REFERENCE.vault.address_hex) requireThat(!account.signer && !account.writable, 'VAULT_PROGRAM_PRIVILEGES');
  }
  const used = new Set([0, ...parsed.instructions.flatMap(instruction => [instruction.programIndex, ...instruction.indices])]);
  requireThat(used.size === parsed.accounts.length, 'UNUSED_ACCOUNT');
  requireThat(parsed.accounts.some(account => account.address === plan.account && account.writable && !account.signer) && parsed.accounts.some(account => account.address === REFERENCE.config_hex && !account.writable && !account.signer) && parsed.accounts.some(account => account.address === REFERENCE.ruleset_hex && !account.writable && !account.signer), 'REQUIRED_ACCOUNT_BINDING');
}

export function reviewPreflight(request, plan, observation, now = Date.now()) {
  const validated = validateRequest(request);
  const context = { review_only: true, reference: REFERENCE, draft: DRAFT, plan, observation };
  requireThat(Buffer.byteLength(canonical(context)) <= DRAFT.max_context_bytes, 'REVIEW_CONTEXT_BOUND');
  const reasons = [];
  let inspection = null;
  try {
    requireThat(validated.messageHash === request.message_sha256, 'MESSAGE_HASH_MISMATCH');
    inspection = parseMessage(validated.message);
    inspectBindings(inspection, plan, observation, request, now);
  } catch (error) { reasons.push(error instanceof SignerError ? error.code : 'REVIEW_CONTEXT_INVALID'); }
  const purpose = plan?.purpose_claim;
  const decision = { version: 'p30-review-preflight-decision-v1', status: 'unavailable', reasons: [...reasons, ...BLOCKERS], message_sha256: validated.messageHash, context_sha256: digestObject(context), policy_version: DRAFT.version, policy_sha256: DRAFT_HASH, inspection, authority: 'none', signing_enabled: false, review_only: true, structural_binding_checks_passed: reasons.length === 0, claimed_purpose: purpose ?? null, decoded_action: null, why_considered_after_review: Object.hasOwn(PURPOSES, purpose) ? PURPOSES[purpose] : null };
  return { validated, context, decision };
}

export function recordReview(store, request, plan, observation, now = Date.now()) {
  requireThat(store.mode === 'operational', 'REVIEW_LEDGER_MUST_FORBID_SIGNATURES');
  const result = reviewPreflight(request, plan, observation, now);
  return store.record(result.validated, result.context, result.decision);
}
