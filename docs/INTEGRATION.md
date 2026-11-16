# Request identity, durable decisions and backend integration

## Existing backend boundary

`publisher::compile` accepts canonical `JournalWork` and explicit SDK configuration, journal account metadata, recent blockhash, optional priority fee and lookup snapshots. `storage::prepare_message` fences the live account lease, requires the work to be pending/prepared, inserts an immutable `publication_attempts` row, and commits the prepared state. Its existing `(work_id, message_sha256)` uniqueness permits exact retries only with the same epoch/context. It does not authorize a signer, preserve a signature or submit a transaction.

This signer consumes an additive local JSON transport for the existing `publisher::SignRequest`. No backend route, database connector, migration or service configuration is changed. The request shape is in `contracts/backend-v1.d.ts`:

```json
{
  "version": "setl8-sign-request-v1",
  "backend_instance": "configured-backend-namespace",
  "account": "64 lowercase hex characters",
  "work_id": "1",
  "attempt_id": "1",
  "lease_epoch": "1",
  "holder": "publisher-holder",
  "message_base64": "canonical padded base64 of the exact serialized_message",
  "message_sha256": "64 lowercase hex characters",
  "last_valid_block_height": "100"
}
```

`message_base64` transports Rust `SignRequest.message` losslessly. IDs/epoch are positive i64 decimal strings; height is a u64 decimal string. No float conversion is permitted. Unknown fields, parsed transaction descriptions and embedded trust claims are rejected. `backend_instance` is an explicit namespace for a future authenticated backend principal; the current local value is an unauthenticated claim and grants no authority.

## Identity defined before signing

Identity is SHA-256 of the sorted-key canonical JSON object `{domain:"setl8-sign-identity-v1", backend_instance, account, work_id, attempt_id}`. This identifies an immutable prepared attempt, not a lease renewal, message hash or transaction submission. The request fingerprint is SHA-256 of the complete validated request; exact original message bytes are retained in canonical base64 and independently hashed. Hashes, hex strings and decimal strings preserve their exact validated representation.

The durable record binds identity to the full request fingerprint, exact message SHA-256, immutable policy context SHA-256, policy/configuration version and digest, and decision. Request, trusted-context snapshot, decision, creation time and provenance are persisted. A retry with the same identity must match request/context/policy digests. Different bytes, claimed hash, lease epoch, holder, validity height, context or policy version fail with `IDENTITY_CONFLICT` and do not overwrite history. Repeated identical conflicts do not grow the audit; at most 16 distinct conflict fingerprints are retained per identity.

An unchanged retry returns the original immutable decision. `current_check` distinguishes the present policy evaluation from the historical decision: a previously approved fixture snapshot can now be expired. `get` returns `current_check:null` because it makes no fresh authority check. Signature creation/release always revalidates against the exact original context digest and current time. A changed context requires reconciliation/new prepared identity; it cannot silently authorize an old decision.

New fixture approvals conservatively reserve the account in immutable history. Another prepared attempt for the same account receives a durable `ACCOUNT_RECONCILIATION_REQUIRED` refusal. Lease/blockhash expiry never releases that reservation. There is deliberately no production resolver or automatic release; the reviewed chain/fence protocol is pending. Independent synthetic accounts allow successive demo runs.

## Durable boundaries

| Boundary | Durable fact | Meaning |
| --- | --- | --- |
| Backend prepare commit | Existing immutable publication attempt + exact compiled bytes/context | Local preparation under the backend's then-current fence |
| Signer decision commit | Request, context, policy/version, inspection and audit event in one SQLite transaction | Historical inspection result; operational result remains unavailable |
| Signing-start commit | `SIGNING_STARTED` event | Signature creation may occur after this point; interruption is uncertain |
| Fixture signature commit | Verified exact-byte signature + public key + audit event atomically | Fixture signature can be recovered and explicitly released |
| Submission | No implementation | A separate transport must use the original bytes, never a recompiled message |
| Chain finality/reconciliation | No implementation | Requires authenticated final evidence linking exact message/effects to work and journal sequence/hash |

If the decision committed but its reply was lost, exact retry retrieves it. If the process dies before signing starts, the decision survives but the disposable key does not; new fixture keys cannot claim that signer. If it dies after `SIGNING_STARTED` and before signature commit, `recover` records `RECOVERY_REQUIRED` with signature creation unknown and blocks automatic signing. If it dies after signature commit, explicit fixture release can verify/retrieve the stored signature without the lost private key, subject to current-context/freshness checks. A failed signature commit never returns an unpersisted signature.

The fixture signature cryptographically covers only the exact Solana message. Context binding is a signer storage/release check; changing a context cannot retroactively invalidate an already released Solana signature. Likewise, a timeout is not proof that signing/submission did not occur, and an expired lease does not revoke an already produced signature. There is no exactly-once transaction transport claim.

## Required fencing/reconciliation adapter

The implemented operational adapter is `AuthorityUnavailableV1`. It has no RPC client, backend database access, chain attestation method or lease oracle. The following protocol requirements are the handoff for a separately reviewed integration, not fabricated runtime APIs:

1. Authenticate the service and bind its stable instance namespace independently of the body. Fetch the exact immutable work and prepared attempt through an authorized read capability. Compare account/work/attempt, exact message bytes/hash, immutable compile context and current holder/epoch; reject both older and future epochs relative to authoritative current state.
2. Obtain independently authenticated account/config/program/lookup/blockhash evidence at an approved commitment and freshness boundary. Enforce exact origin, journal preconditions, payload, compute/fee policy, deployment and cluster identity. Backend sequence/ownership/deployment/lease claims cannot establish these facts.
3. Atomically acquire/verify a signing reservation associated with the exact prepared identity, current lease epoch and inspected context, under an agreed fencing authority. Define which independently durable state is consulted immediately before signature creation and release, including behavior during partitions or ownership transfer. A preliminary `prepare_message` check alone cannot cover this interval.
4. Preserve any produced or possibly produced signature across lease transfer. An uncertain predecessor blocks replacement. Reconcile prior attempt/message/signature and validity with actual journal sequence/hash and authenticated chain transaction/effects, including the possibility that it landed but final evidence is delayed. Never infer absence from a timeout or local lease expiry.
5. Require a new prepared attempt and full inspection for changed blockhash/message bytes. Agree a durable signature-receipt contract and original-message submission path. Verify Ed25519 against exactly the inspected bytes and returned signer/hash before attaching it. Record submission attempts separately from finalized effects. The existing backend has no implemented signature persistence/transport/finality consumer in this milestone.

The eventual interface must preserve raw provenance and finality/observation identity, monotonic fencing state, uncertainty, and durable reconciliation receipts. Exact endpoint/authentication/attestation/reservation schemas await the responsible owners; no backend database schema is privately selected here. The account reservation cannot be unlocked by a backend-supplied `reconciled:true` flag.
