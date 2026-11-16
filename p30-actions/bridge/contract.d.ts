import type { SignRequestV1, Hex32, DecimalU64 } from '../../contracts/backend-v1.js';

// Draft integration contract: backend/observer/candidate roles must be agreed by Origin.
// JSON requests contain references only. They cannot provide any trusted-role evidence.
export interface PrepareJournalV1 {
  version: 'p30-devnet-journal-prepare-v1';
  run_id: string;
  stage: 'Market' | 'Close';
  trusted_work_id: Hex32;
  work_evidence_sha256: Hex32;
  sign_request: SignRequestV1;
}
export interface ProvenanceV1 {
  source_id: string;
  operator: 'backend' | 'solana' | 'onfinality' | 'sdk';
  evidence_sha256: Hex32;
  observed_at_ms: number;
}
export interface JournalHeadV1 { sequence: DecimalU64; hash: Hex32 }
export interface CanonicalJournalV1 {
  // Canonical byte output is preserved verbatim. No re-batching or guessed codecs.
  raw_batch_hex: string;
  start: JournalHeadV1;
  end: JournalHeadV1;
}
export interface PreparedWorkV1 {
  version: 'p30-trusted-prepared-work-v1';
  trusted_work_id: Hex32;
  run_id: string;
  run_created_at_ms: number;
  run_expires_at_ms: number;
  stage: 'Market' | 'Close';
  backend_instance: string;
  account: Hex32;
  origin_sha256: Hex32;
  account_state_sha256: Hex32;
  account_binding?: { trader: string; challenge_id: DecimalU64; size_s: DecimalU64 };
  intent?: { kind: 'Market' | 'Close'; market: 0; qty: DecimalU64; nonce: 1 | 2; target_nonce: 0 };
  canonical_job_sha256?: Hex32;
  source_policy_sha256?: Hex32;
  work_id: string;
  attempt_id: string;
  holder: string;
  lease_epoch: string;
  lease_expires_at_ms: number;
  context_expires_at_ms: number;
  source_time_ns: { run_created: DecimalU64; run_expires: DecimalU64; lease_expires: DecimalU64; context_expires: DecimalU64; observed: DecimalU64 };
  fence_id: Hex32;
  runtime_fingerprint: string;
  wallet_intent_sha256: Hex32;
  verifier_evidence_sha256: Hex32;
  canonical_state_sha256: Hex32;
  compile_context: unknown;
  journal: CanonicalJournalV1;
  compute_units: number;
  provenance: ProvenanceV1;
}
export interface ObservationV1 {
  version: 'p30-journal-observation-v1';
  provenance: ProvenanceV1;
  commitment: 'finalized';
  slot: DecimalU64;
  genesis_hex: Hex32;
  lev_image_sha256: Hex32;
  vault_image_sha256: Hex32;
  config_hex: Hex32;
  ruleset_hex: Hex32;
  evaluator_hex: Hex32;
  account: Hex32;
  origin_sha256: Hex32;
  account_state_sha256: Hex32;
  head: JournalHeadV1;
  message_sha256: Hex32;
  blockhash_hex: Hex32;
  blockhash_source_slot: DecimalU64;
  valid_blockhash_hex: Hex32; // Adapter includes this value only from isBlockhashValid's true result.
  current_height: DecimalU64;
  last_valid_block_height: DecimalU64;
  fee_lamports: DecimalU64; // getFeeForMessage of these exact bytes; no local fee guess.
  evaluator_rent_lamports: '0';
  simulation_sha256: Hex32; // Full independently normalized simulation evidence, not a safety boolean.
  sdk_snapshots?: { observedSlot: DecimalU64; chainTime: DecimalU64; [record: string]: unknown };
}
export interface DecodedPostJournalV1 {
  version: 'p30-decoded-post-journal-v1';
  kind: 'post_journal';
  candidate_sha256: Hex32;
  account: Hex32;
  application_data_hex: string;
  ordered_accounts: Hex32[];
  // Exact expected global account privileges include payer and program accounts.
  account_privileges: { address: Hex32; signer: boolean; writable: boolean }[];
  journal: CanonicalJournalV1;
}
export interface DecoderAdapterV1 {
  candidate_sha256: Hex32;
  source_id: string;
  decodePostJournal(message_base64: string): DecodedPostJournalV1;
}
export interface TrustedWorkSourceV1 {
  source_id: string;
  profile_sha256: Hex32;
  // Authenticated fixed owner DB/profile and canonical persisted work. The guard
  // declares held-transaction or fresh-recheck mode. A local signer transaction
  // does not imply an atomic transaction spanning the external owner database.
  withPreparedWork<T>(reference: PrepareJournalV1, callback: (work: PreparedWorkV1, guard: { mode: 'held-transaction' | 'fresh-recheck'; revalidate(): Promise<PreparedWorkV1> }) => T | Promise<T>): Promise<T>;
}
export interface ObserverAdapterV1 {
  operator: 'solana' | 'onfinality';
  source_id: string;
  // Observe the SAME submitted blockhash/message/account. Independent latest
  // blockhash responses need not agree. minContextSlot is a lower bound only.
  observe(reference: PrepareJournalV1, work: PreparedWorkV1): Promise<ObservationV1>;
}
export interface PrepareJournalResultV1 {
  version: 'p30-devnet-journal-result-v1';
  status: 'prepared_unsigned' | 'refused' | 'blocked';
  identity: Hex32 | null;
  duplicate: boolean;
  refreshed_unsigned?: boolean;
  reservation_state: 'RESERVED' | 'RELEASE_STARTED' | 'SIGNED' | 'UNKNOWN' | 'FINALIZED' | 'OBSOLETE' | null;
  message_base64: string | null;
  message_sha256: Hex32 | null;
  context_sha256: Hex32 | null;
  current_context_sha256: Hex32 | null;
  policy_sha256: Hex32;
  candidate_sha256: Hex32 | null;
  reasons: string[];
  signature: null;
  submission: 'not_performed';
  authority: 'none';
  evidence_mode: 'offline-fixture' | 'reviewed-adapters';
}
export interface ReleasedJournalSignatureV1 {
  public_key: Hex32;
  signature: string; // 64-byte lower-case hex, verified over the original exact message.
  message_hash: Hex32;
  context_hash: Hex32;
}
export interface RecoverSignatureRequestV1 {identity:Hex32}
export interface StageJournalSemanticGrantV1 {
 version:'p30-stage-journal-semantic-grant-v1';
 key_alias:'p30-devnet-throwaway-evaluator';
 evaluator_hex:Hex32;
 candidate_sha256:Hex32;
 policy_sha256:Hex32;
 reference_sha256:Hex32;
 run_id:Hex32;
 account:Hex32;
 trader:string;
 max_market_qty:DecimalU64;
 run_deadline_ms:number;
 expires_at_ms:number;
 approval_evidence_sha256:Hex32;
 job:{stage:'Market'|'Close';work_id:string;wallet_intent_sha256:Hex32;semantic_sha256:Hex32};
 predecessor:null|{identity:Hex32;authority_plan_sha256:Hex32};
}
export interface StageGrantReadinessRequestV1 {
 run_id:Hex32;account:Hex32;trader:string;stage:'Market'|'Close';work_id:string;
 wallet_intent_sha256:Hex32;semantic_sha256:Hex32;run_deadline_ms:number;
}
export interface StageGrantReadinessResultV1 {
 version:'p30-stage-grant-readiness-v1';
 status:'ready'|'absent'|'expired'|'mismatch';stage:'Market'|'Close'|null;
 grant_sha256:Hex32|null;expires_at_ms:number|null;reasons:string[];
 identity?:Hex32;message_sha256?:Hex32;
}
export interface ReleaseJournalRequestV1 {
 prepare:PrepareJournalV1;grant_sha256:Hex32;expires_at_ms:number;
}
export interface RecoverSignatureResultV1 {
 version:'p30-devnet-journal-recover-signature-v1';
 status:'signature_recovered'|'UNKNOWN';
 identity:Hex32;message_sha256:Hex32|null;
 signature_status:'stored'|'unknown';signature?:ReleasedJournalSignatureV1;
 message_base64?:string;packet_base64?:string;packet_sha256?:Hex32;
 reservation_state?:'SIGNED'|'FINALIZED';
 submission:'unknown';automatic_resign:false;acquisition:'not_performed';
 authority_release:'not_started';ledger_mutated:false;
}
export interface ReleaseJournalResultV1 {
  version: 'p30-devnet-journal-release-v1';
  status: 'blocked' | 'signature_stored' | 'signature_recovered' | 'reconciliation_required';
  signature?: ReleasedJournalSignatureV1 | null;
  signature_status?: 'unknown';
  authority_release?: 'not_started' | 'unknown';
  identity?: Hex32 | null;
  message_sha256?: Hex32 | null;
  automatic_resign?: false;
  reasons?: string[];
  submission: 'not_performed' | 'unknown';
}
export interface FirstRunStagePolicyV1 {
  version: 'p30-first-run-btc-journal-v1';
  market: { market_id: 0; nonce: 1; qty_min_units: '200'; qty_step_units: '200'; qty_max_units: '10000'; required_chain_start_sequence: '0' };
  whole_close: { market_id: 0; nonce: 2; wire_target_nonce: 0; predecessor_market_nonce: 1; qty_units: '0'; prerequisite: string };
  max_journal_jobs: 2;
  max_unsigned_revisions_per_job: 4;
  fee_cap_lamports: '10000';
  run_fee_cap_lamports: '20000';
  priority_micro_lamports: '0';
  rent_lamports: '0';
  max_run_ms: 3600000;
  max_chain_observation_age_ms: 15000;
  unknown_or_conflicting_reference: string;
  authority_grant: 'absent; implementation proposal only';
}
// This DTO never supplies trusted evidence or grants acquisition/signing authority.
// The separate fixed CLI assembles reviewed adapters. Real access remains gated;
// this signer has no submission path, and uncertain results require exact recovery.
