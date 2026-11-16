# Isolated signer milestone 1

Completed locally on **26 October 2026, Asia/Kolkata**, in `/Users/rovik/Documents/setl8-sign`. This folder was absent at inspection and contained no work to overwrite. Only this signer directory was created/modified. The backend and SDK were read-only references; the verifier and canonical repositories were not changed. No operational private keys, transaction submissions, deployments, remote, branch, commit or push were used.

## Delivered

The CLI provides exact-message inspection and hashing; bounded independent legacy/v0 parsing; account/program/instruction inspection; a strict publisher-journal allowlist; SDK canonical payload/hash/PDA checks; explicit missing-evidence decisions; immutable SQLite request/context/policy/decision records; append-only linked audit; restart-safe identity conflicts and idempotency; conservative account reservation; bounded errors/limits; read-only inspection; admission shutdown/resume; and uncertain-signature recovery. There is no public listener.

Fixture tooling generates Ed25519 keys in memory and synthetic evidence. It approves only the exact inspected request/context, signs the stored original bytes without recompilation, verifies them, persists a signature before release, and keeps signatures out of ordinary responses. A fixture signature is explicitly labeled and conveys no production authority. No key import or production signing path is implemented.

Node 22.23.2 matches the existing SDK and uses maintained native Ed25519 support. SQLite with FULL synchronous commits, rollback journals, immutable rows and writer transactions supplies the durable decision boundary without another native dependency. The Node SQLite API is still experimental; this is a documented local-foundation choice requiring production review. Lockfile installation is offline with no signer npm dependencies. SDK source/dist checks are historical drift evidence, not a release/deployment attestation.

## Contracts inspected

Backend service/upstream documents, `publisher::compile`, `publisher::SignRequest`, storage `prepare_message`, immutable publication-attempt migration and the publisher test establish the current handoff. The SDK's status/compatibility manifest, compiler, canonical journal decoder/hash, source instruction bindings, lookup decoder and PDA helpers establish the accepted development surface. The existing SDK graph was queried before source exploration; no reference graph was modified.

Historical development pins remain SDK **0.1.0-dev.4**, **setl8-sdk-dev-v1**, runtime **2c70883ac805f02844530cab5989a98f769ef73e**. The backend upstream document explicitly waits for the reviewed combined runtime API-v3 candidate and compatible SDK handoff. This signer did not re-export, repin, privately patch canonical/vendor code, or implement substitutes for those pending APIs. Selected read-only reference digests are in `compatibility/reference-evidence.json`; SDK source/dist drift evidence is in `compatibility/sdk-evidence.json`.

## Decisions and fencing

The identity is domain-separated SHA-256 of backend namespace, account, work ID and prepared attempt ID. Complete request, exact bytes/hash, policy/configuration version/hash and trusted-context digest are bound immutably. Exact retries recover the original decision; changed content/context/fence claims fail. Current evaluation is reported separately from an immutable historical result.

Signing-start and signature-commit are distinct durable events. Recovery never treats an absent committed signature as proof that no signature was created. Pending starts become `RECOVERY_REQUIRED`; there is no automatic resign. Local fixture account reservations do not expire with a lease and cannot be automatically cleared by a new attempt. This is a conservative development gate; an actual external fencing/reconciliation adapter remains unavailable.

Backend preparation, signer inspection/approval, signature creation, submission and chain finality are documented separately. Timeout/lease expiry does not revoke signatures or establish transport absence. No exactly-once transport or actual chain finality is claimed. The existing backend has no newly implemented signature consumer, submission service or finalized-publication mapping from this work.

## Validation

`npm ci --ignore-scripts --offline` and `npm run check` pass. **31 test groups pass, zero failures.** The check includes syntax validation and exact local SDK evidence verification. The backend TypeScript contract also passes a separate no-emit typecheck using the existing sibling compiler. Full TAP and a machine-readable summary are retained in `evidence/validation.tap` and `evidence/validation.json`; `evidence/code-manifest.json` fingerprints the tested source.

The suite checks independent parsing against the official Solana decoder for SDK-compiled legacy/v0 synthetic transactions; every truncation of valid messages; trailing bytes; shortvec/version/header/packet/count/index bounds; unsafe JSON/input limits; canonical payload/sequence/hash; instruction/account/PDA/order/signer/privilege failures; compute/fee/lookup/trust/fence failures; operational refusal; exact-byte Ed25519 verification with every byte individually changed; policy-context release rejection; stable retries/conflicts; account reservation; concurrent CLI retries; read-only file-byte stability; admission controls; audit tampering; and bounded storage/lock errors.

Six child-process SIGKILL points cover both sides of decision commit, signing-start commit, signature creation, an open signature-commit transaction, and after signature commit. SQLite rolls back uncommitted records. A committed signature is recoverable; an interrupted start remains explicitly unknown. Actual SQLite-full rollback, audit/row exhaustion and the 250 ms busy timeout are exercised. File isolation tests verify a symlinked parent is rejected before any directory can be created outside the signer.

The saved fresh demonstration reports signature verification, byte-change rejection, context-change rejection, conflicting-identity rejection, duplicate retry and audit integrity. Its exact public result is in `evidence/fixture-demonstration.json`. Saved request/context fixtures are separately labeled synthetic; they expire and cannot be reused as live authority. The demonstration database lives in the private ignored `evidence/fixture-run/` directory. A separate operational smoke decision persists `unavailable` and `signature:null` in `data/`, with its public response saved in `evidence/operational-unavailable.json`. Both stores verify; the fixture store also passes its retained exact audit-tip check. No actual chain/network observations were taken, and no real-wallet or deployed compatibility check was performed.

Graph maintenance uses `graphify update .` with AST extraction only and no semantic API cost: 212 nodes, 444 edges, 15 communities. Its navigation artifacts are local code documentation, not trust evidence.

## Required next handoffs

1. **Claude/runtime owner:** deliver one reviewed combined runtime export/manifest at the agreed API-v3 boundary, including changed journal-types/program semantics and the actual origin/configuration/lifecycle contracts. The backend's pending configuration history, complete outcomes, checkpoint/retention and lifecycle preconditions remain canonical-owner requirements; this signer implemented none of them. Identify exact release source/features/build/IDs and provide binary/IDL generation provenance.
2. **SDK owner:** deliver the compatible reviewed release/profile after that combined runtime, canonical payload/hash/account/PDA/CU/format/proof/lookup interfaces and vectors for the changed runtime/program. Final program/deployment/genesis compatibility must be separately established. Preserve historical evidence; replacing development digests is not production authorization.
3. **Backend owner:** agree authenticated service identity/namespace and exact JSON mapping, immutable compile-context schema, authorized read capability for work/prepared attempts, current lease/fencing authority, durable reservation/reconciliation receipts, signature persistence/verification, exact-original-message submission, and authenticated finality-to-work/intent mapping. No backend DB or configuration was touched.
4. **Independent evidence owner:** supply fresh authenticated chain/account/config/lookup/blockhash/fee evidence and reviewed deployment identity. Define commitment/finality, provider trust/corroboration, observation provenance, staleness and partition behavior. Backend claims cannot supply this authority.
5. **Custody/operations owner:** choose reviewed encrypted-key/hardware/HSM custody, authentication/authorization, local process/host isolation, unlock/rotation/recovery/zeroization controls, dead-man/health policies, durable audit anchoring/backups, storage retention and incident reconciliation. No production values or dead-man policy were silently selected.

Operational behavior stays `unavailable` with `signature:null` until these requirements are reviewed and implemented in a later milestone. The foundation and its fixture checks are runnable now; pending interfaces are documented as pending.
