# Signer milestone 2 report

Completed locally on **26 October 2026, Asia/Kolkata**, awaiting Origin review. The scope is the bounded cross-language fixture bridge in `/Users/rovik/Documents/setl8-sign/m2`. No backend/SDK/canonical/verifier source, configuration, database, lockfile or service was changed. No real operational key, transaction submission, deployment, runtime workaround, repin, commit, remote or push was used.

## Result

All **18 actual Rust-publisher compiled messages** pass unchanged through M1's independent Node inspection/policy/store/signature path and verify in Rust against their original captured bytes. The fixed matrix is:

| Dimension | Values |
| --- | --- |
| Message format | Legacy; v0 with a contributing synthetic lookup table |
| Application | post_journal; report_fail StaticFloor 0; report_fail PhaseQuick 1 |
| Priority fee | Absent; explicit zero; 125 micro-lamports/CU |

Only Node generates the disposable Ed25519 evaluator private key; Rust receives its public key. The Rust helper calls the actual public backend publisher wrapper and `SignRequest::validate_hash`. Node does not invoke its compiler, reorder accounts, reserialize the message or substitute another message under a collected signature. Rust `verify_strict` sees the saved original message bytes, not a recompiled message.

The helper constructs synthetic codec-level `JournalWork`; it does not run the evaluator or claim those events represent a real approved job. Source SDK journal hashes and payload codecs are used directly, without implementing an evaluator/runtime substitute. The work/attempt/epoch/holder/account/message/hash/height transport maps actual `SignRequest` fields; M1's existing version/namespace envelope remains explicitly synthetic.

## Validation retained

`node m2/check.mjs` passes: **3 Rust unit tests, 5 Node test groups, 18 signed combinations, 171 main-matrix rejection/conflict assertions, and 55 Rust signature/hash checks**. Additional malformed/oversized/helper-argument checks and one unsigned priority-price precision rejection are included in the scoped groups. The full M1 suite was not rerun.

The 55 Rust checks comprise 18 successful original-message verifications, 18 changed-byte cryptographic failures with correctly recomputed changed hashes, 18 wrong-returned-hash failures where the original signature remains cryptographically valid, and one fresh verification after reopening SQLite. The verifier reports `recompiled:false` in every result.

Each signed case also exercises direct raw-message blockhash substitution, exact journal payload substitution, application account-index substitution, incorrect claimed message hash, same-identity request/context conflicts, changed-context signature-release rejection, idempotent signature retry, and operational `unavailable`/`signature:null`. The nine v0 cases additionally substitute raw lookup contents and require account-relationship refusal. The large priority-price fixture preserves `9007199254740993` exactly as a decimal string across Rust/Node and is refused by M1's unchanged fee policy; it is never signed.

The completed run took **3,962 ms** and is retained at:

`/Users/rovik/Documents/setl8-sign/m2/data/bridge-RbIwgz`

It has 18 exact case artifacts, 99 durable fixture decisions, 18 fixture signatures and 171 audit events. Its separate operational store has 18 unavailable decisions and zero signatures. The saved fixture audit tip is `395d860848be9c02ef83d4db5c5d2b174731f6f93ed427c81c697f9849e975d0`; the operational tip is `3f8bd77bacb218bd22025c44c85bee125de983e35b58f47d8516c2bff495412c`. Both stored integrity checks pass. Saved evidence windows expire; cryptographic offline verification does not confer fresh release permission.

Evidence paths:

- `m2/evidence/validation.json`: concise completed scoped gate and toolchain counts.
- `m2/evidence/check.log`: exact successful scoped command/test output.
- `m2/evidence/latest-run.json`: complete case index, sizes, hashes, negative-check counts and artifact paths.
- `m2/evidence/reopened-rust-verification.json`: Rust verification of bytes/signature read from reopened SQLite.
- `m2/evidence/priority-precision.json`: unsigned >2^53 fee-precision refusal.
- `m2/evidence/build.json`, `m2/dependency-evidence.json`, `m2/evidence/source-manifest.json`: local build/source provenance and drift guards.
- `m2/evidence/m1-preservation-before.json` and `m2/evidence/m1-preservation-after.json`: unchanged accepted M1 artifacts.
- `m2/evidence/resumption.json`: reuse of the completed run and signer-only build-cache cleanup.

An initial development run stopped at an overly strict test mutation-span assertion. Only the new bridge helper was corrected to use the validated message header position; the completed scoped rerun then passed. On the later usage-limit resumption request, the finished outputs were reused and there were no live bridge/Cargo processes. No new campaign was started after resumption.

## Preservation and dependency boundary

All **42 pre-M2 signer files** covered by the baseline manifest remain byte-identical. This includes M1 source, package files, reports/evidence, existing local databases and Origin's `.origin-review-1792960582817102000/signer.sqlite` store. Generated graph navigation and node_modules/test temporary directories were excluded explicitly; no original evidence was replaced with an M2 result.

The Rust fixture is a signer-owned Cargo workspace and lockfile, using Rust 1.94.0. It links the existing `setl8-publisher` and `setl8-common` crates and the publisher's frozen SDK path. Its native SDK sources match both the accepted existing backend import manifest and the sibling SDK. The unchanged Node loader verifies its 51 recorded SDK source/dist files; the M2 guard verifies 36 selected backend/native SDK files. Only relevant inherited workspace package/dependency fields are checked, so unrelated gateway/prototype source changes are outside this fixture dependency boundary.

SDK **0.1.0-dev.4**, profile **setl8-sdk-dev-v1** and historical runtime **2c70883ac805f02844530cab5989a98f769ef73e** remain unchanged. These checks establish local source-level fixture interoperability, not deployed or reviewed production compatibility. Build/source hashes are local evidence, not independent attestations or protection against a hostile local account changing the whole environment.

## Resource handling and operational gates

The helper bounds input/output and accepts one request per process. Node bounds subprocess time/output, the matrix, artifact sizes and test/check subprocesses. M1's parser/storage/lease/context limits continue unchanged. The Cargo target was 140,615,192 bytes at its successful build, under the configured 512 MiB post-build check. That check does not reserve host disk or prevent concurrent unrelated processes from consuming available space.

After the completed gate, host disk pressure prevented a reporting heredoc. Automatic approval review rejected an `rm -rf` command form. A safer signer-scoped `cargo clean` removed 725 rebuildable M2 target files (134.1 MiB). The verified executable was retained and restored with the exact recorded SHA-256, and all fixture stores/evidence remained intact. Subsequent dependency, executable and M1-preservation checks pass. No unrelated cache or repository was cleaned, and no test/signing campaign was rerun for this cleanup.

Operational `decide` remains unavailable. Independent backend authentication, chain/configuration/deployment/lookup/blockhash evidence, current fence/reservation/reconciliation authority, key custody and dead-man policies, original-message transport and chain finality remain pending. Nothing in this fixture bridge authorizes production signing, claims transport exactly once, or revokes an existing signature when a lease expires.
