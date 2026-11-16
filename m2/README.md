# Signer milestone 2: Rust → Node → Rust fixture bridge

This separate milestone exercises exact messages from the **actual backend publisher's Rust compile wrapper**, the unchanged Node signer, and a Rust Ed25519 verifier. All inputs, account state, lookup observations, fee policies and fencing facts are synthetic. Operational signing stays unavailable.

M1 implementation, reports, evidence, package files and Origin's `.origin-review-1792960582817102000` store are preserved byte-for-byte. M2 adds files only beneath `m2/`, apart from the required regenerated root code-graph navigation artifacts. See [preservation evidence](evidence/m1-preservation-after.json).

## Run a future scoped check

From `/Users/rovik/Documents/setl8-sign`, with Node 22.23.2 and Rust 1.94.0 installed:

```sh
node m2/check.mjs
```

This checks the historical SDK/dependency hashes and M1 preservation, syntax, signer-owned Rust formatting, three Rust unit tests, an offline locked build and five Node test groups. It runs only M2's scoped checks. It does not rerun the M1 suite, run a backend service, connect to PostgreSQL, or test unrelated backend/canonical work.

To make another explicit fixture demonstration using the retained verified executable:

```sh
node m2/bridge.mjs
```

This runs the fixed 18-case matrix with newly generated in-memory Node keys, producing a new private `m2/data/bridge-*` directory. It does not overwrite prior fixture stores. Default stdout contains only a compact summary and the result path; exact public fixture signatures are labeled and saved in that run's case artifacts and SQLite store. No private key material leaves the Node process. No key-import, key-file, production-mode or listener argument exists.

The completed accepted-for-review run is already retained; no new campaign was run after the usage-limit resumption message. Read [the retained results](evidence/latest-run.json), [validation](evidence/validation.json) and [milestone report](MILESTONE_2.md) without rerunning it. Its 60-second synthetic evidence windows have expired; stored signatures can still be verified offline, but those snapshots do not authorize later signature release.

## Why these dependencies

`m2/rust` is its own Cargo workspace with its own lockfile and target directory. It consumes `setl8-publisher`, `setl8-common` and the exact frozen `setl8-sdk` path already used by that publisher. The SDK remains **0.1.0-dev.4**, profile **setl8-sdk-dev-v1**, historical runtime **2c70883ac805f02844530cab5989a98f769ef73e**. The frozen Rust SDK files are checked against the existing accepted backend import manifest and the sibling SDK sources. The unchanged Node SDK adapter checks its existing 51 source/dist evidence files.

Using the publisher's own SDK path avoids duplicate same-version Rust SDK types from different path packages. The bridge verifies 36 selected compiler dependency files and only the relevant inherited backend workspace package/dependency declarations. It does not depend on concurrently changing gateway/prototype source or service configuration. Cargo compiles only the selected library dependency graph; all outputs are confined to `m2/rust/target`. No upstream file or lockfile is edited or regenerated.

## Exact-byte flow

1. Node `FixtureSigner` generates the only disposable evaluator key. Its public key goes to Rust through a bounded JSON stdin request.
2. Rust creates codec-only synthetic `JournalWork`, calls actual `setl8_publisher::sdk_batch` and `setl8_publisher::compile`, and constructs the actual public `setl8_publisher::SignRequest`. It calls `validate_hash` and exports each real field losslessly. Journal encoding, genesis/ending hashes, account derivation, lookup snapshots and message compilation come from that Rust dependency graph.
3. Node adds the already defined M1 envelope version and an explicitly synthetic backend namespace, plus synthetic context provenance/time windows. It never compiles a JavaScript message. The unchanged M1 independent parser, policy, SQLite decision/signing transitions and `FixtureSigner.signApproved` inspect, store, sign and verify the received original message bytes.
4. Rust receives the captured original byte string, original SHA-256, returned SHA-256, public key and fixture signature. `ed25519-dalek` 2.2.0 `verify_strict` checks that signature against those bytes. Both hashes must match Rust's independently computed SHA-256. The verifier never invokes a message compiler or serializer.

The bridge compares resolved instruction/account semantics against the expected source contract. Rust and JavaScript account-key ordering is never required to be identical. There is no newly invented backend API, network route, external signing authority or runtime lifecycle behavior.

## Bounds and retained outputs

- Rust stdin ≤16 KiB; stdout ≤64 KiB; at most one typed produce/verify request per process; unknown/duplicate fields and noncanonical wide numbers fail.
- Each Rust subprocess has a 5-second timeout and bounded output. The matrix is fixed at 18 signed cases; runtime checks a 120-second budget before each case and at completion. The check runner also bounds the full Node test subprocess to 120 seconds.
- Each generated JSON case artifact is ≤64 KiB. M1's message, parse, storage, audit, locking and context-expiry limits remain unchanged.
- Each Cargo check/build subprocess has a 120-second timeout and ≤128 KiB captured output. The target size is checked against a 512 MiB cap after a build, with ≤30,000 entries scanned. This is a post-build check, not a live filesystem quota or reservation against other processes filling the disk.
- On resumption a full host disk blocked a shell heredoc. Signer-scoped Cargo cleanup removed only rebuildable M2 intermediates. The exact verified executable and all fixture stores/results were retained, and its hash was checked again. A future full check rebuilds those intermediates offline.

Primary evidence is `evidence/validation.json`, `evidence/check.log`, `evidence/latest-run.json`, `evidence/reopened-rust-verification.json`, `evidence/priority-precision.json`, `evidence/build.json` and the before/after preservation manifests. `latest-run.json` locates the 18 exact case artifacts and their hashes. Older partial development stores are separate; the completed run is selected explicitly.

Production authentication, independent chain/configuration/deployment/lookup evidence, real fence/reservation/reconciliation authority, custody and dead-man policy, submission and finality are unchanged pending requirements. The historical source-level interoperability demonstrated here does not establish those capabilities.
