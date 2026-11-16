# Origin Chat handoff — signer milestone 1

Signer foundation is complete locally in `/Users/rovik/Documents/setl8-sign` (26 October 2026, Asia/Kolkata). Read `README.md` for setup and `docs/MILESTONE_1.md` for the full report. No other repository was modified; no operational keys, submission/deployment, Git initialization/remote/commit/push or backend database access occurred.

- Run `npm ci --ignore-scripts --offline` then `npm run check`: **31 test groups pass**. Evidence: `evidence/validation.json` and `evidence/validation.tap`.
- Run `npm run fixture -- --data-dir ./fixture-data`: in-memory Ed25519 key, synthetic context, exact-byte signature/verification, byte/context/conflict rejection and idempotent retry. Signature omitted unless `--include-signature` is explicit. Six abrupt-exit boundaries and real SQLite capacity/locking/rollback failures are tested.
- Exact compiled legacy/v0 bytes are parsed independently, then canonical SDK payload/hash/PDA/expected-account checks enforce only compute budget + optional exact priority fee + post_journal/report_fail. Durable identity binds backend namespace/account/work/prepared attempt to exact request/context/policy digests.
- SQLite stores immutable decisions, provenance, hash-linked audit and fixture signatures. Unknown signing starts require reconciliation; local account reservations never disappear on lease expiry. Read-only get/list/audit/status/verify and durable admission shutdown/resume are available.
- Normal `decide` always returns `unavailable`, `signature:null`; it accepts no trusted-context claims. Operational authentication, independent chain/lookup/deployment evidence, fencing authority, custody, transaction transport and finality remain unavailable.

Backend handoff and future fencing/reconciliation requirements: `docs/INTEGRATION.md` and `contracts/backend-v1.d.ts`. Allowlist/trust sources: `docs/POLICY.md`. Operator limits/recovery/audit anchoring: `docs/OPERATIONS.md`.

Historical SDK 0.1.0-dev.4 / setl8-sdk-dev-v1 and backend runtime 2c70883 remain development-only. Claude must supply the reviewed combined API-v3 runtime export, followed by a compatible reviewed SDK and actual deployment/account/configuration evidence. Backend owners must agree authenticated prepare/fence/reservation/signature/reconciliation/submission/finality contracts. Custody/authentication/dead-man policies require separate review. No missing runtime API or production policy was invented.

This file is the concise handoff for Origin Chat to review locally; no message was sent to another chat from this workstream.
