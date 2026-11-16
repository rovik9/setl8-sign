# Origin handoff — signer M2

M2 is complete locally in `/Users/rovik/Documents/setl8-sign/m2`, awaiting your review. Full report: `m2/MILESTONE_2.md`. Setup/flow/bounds: `m2/README.md`.

- **18 Rust → Node → Rust fixture combinations pass**: legacy and v0/lookup × post_journal/report_fail reasons 0/1 × absent/zero/positive priority price.
- Actual `setl8_publisher::compile` and `SignRequest` are used via read-only path dependencies on the publisher's frozen SDK copy. Node generates the only disposable private key, sends Rust only its public key, and passes the original Rust message bytes through unchanged M1 parsing, policy, SQLite and signing. No JS compilation or recompiled-message comparison under a signature occurs.
- Scoped gate passes: **3 Rust unit tests, 5 Node groups, 171 main rejection/conflict checks, 55 Rust exact-byte signature/hash checks**, including reopening SQLite. A >2^53 priority price stays exact and is refused unsigned. M1's 31-group suite was not rerun.
- Retained validation: `m2/evidence/validation.json`, `m2/evidence/check.log`, `m2/evidence/latest-run.json`, `m2/evidence/reopened-rust-verification.json`. Full case artifacts/store: `/Users/rovik/Documents/setl8-sign/m2/data/bridge-RbIwgz` (18 signatures, 99 decisions, audit integrity OK). Separate operational store: 18 unavailable decisions, zero signatures.
- **All 42 pre-M2 signer files remain byte-identical**, including M1 reports/evidence and `.origin-review-1792960582817102000`. Before/after manifests are in `m2/evidence/`. The unchanged loader still matches 51 SDK files; M2 additionally verifies 36 stable publisher/common/native SDK files, avoiding unrelated gateway/prototype source.

The completed run was reused after your usage-limit resumption message; no live bridge/Cargo job remained and no fresh campaign was run. Host disk pressure interrupted reporting only. Signer-scoped Cargo cleanup removed disposable intermediates while retaining the exact verified executable and every fixture store/result; no unrelated files were cleaned.

Historical pins and all production gates remain unchanged. Authentication, independently trusted chain/deployment/configuration/lookup/fence evidence, real reservation/reconciliation, custody/dead-man policy, transport and finality remain pending. No backend DB/service changes, operational key, network submission, runtime workaround, repin, deployment, remote, commit or push occurred.

Future scoped checks can run `node m2/check.mjs`; the current results are already retained for review, so no rerun is needed just to inspect them. This handoff is ready for the user's authorized automatic report to Origin Chat `01a163e5-7a42-7e13-b9fd-418a3336624e` on host `local`.
