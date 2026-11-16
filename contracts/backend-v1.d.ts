export type Hex32 = string;
export type DecimalU64 = string;
export type PositiveDecimalI64 = string;

export interface SignRequestV1 {
  version: 'setl8-sign-request-v1';
  backend_instance: string;
  account: Hex32;
  work_id: PositiveDecimalI64;
  attempt_id: PositiveDecimalI64;
  lease_epoch: PositiveDecimalI64;
  holder: string;
  message_base64: string;
  message_sha256: Hex32;
  last_valid_block_height: DecimalU64;
}

export interface PolicyDecisionV1 {
  version: 'setl8-sign-decision-v1';
  status: 'unavailable' | 'refused' | 'fixture_approved';
  reasons: string[];
  message_sha256: Hex32;
  context_sha256: Hex32;
  policy_version: 'setl8-sign-m1-v1';
  policy_sha256: Hex32;
  inspection: unknown | null;
  authority: 'none' | 'disposable-synthetic-fixture-only';
  signing_enabled: false;
}

export interface OperationalResponseV1 {
  identity: Hex32;
  duplicate: boolean;
  state: 'DECISION' | 'SIGNING_STARTED' | 'FIXTURE_SIGNATURE' | 'RECOVERY_REQUIRED';
  decision: PolicyDecisionV1;
  current_check: { status: PolicyDecisionV1['status']; reasons: string[] } | null;
  signature: null;
  submission: 'unavailable';
  finality: 'unavailable';
}

export interface AuthorityUnavailableV1 {
  kind: 'unavailable-v1';
  reviewed_release: false;
  authenticated_backend: false;
  chain_adapter: false;
  fencing_adapter: false;
  sdk_evidence_hash: Hex32 | null;
}

export interface FixtureSignatureV1 {
  identity: Hex32;
  public_key: Hex32;
  signature: string;
  message_hash: Hex32;
  context_hash: Hex32;
  authority: 'disposable-synthetic-fixture-only';
}
