# P30 finite-action review package

This package is a concrete design plus a **non-activating refusal preflight**, not an actual devnet action implementation. Start with [DESIGN.md](DESIGN.md).

```sh
cd /Users/rovik/Documents/setl8-sign
node --check p30-actions/preflight.mjs
node --check p30-actions/preflight.test.mjs
node --test p30-actions/preflight.test.mjs
```

Tests use the installed official Solana message compiler only to make explicitly opaque structural messages. They do not implement or import a P30 action decoder, construct certified action packets, call the pending SDK candidate, sign anything, read keys, make RPC requests or activate a service. The configured evaluator public key is reference data; all generated private keys stay disposable/in-memory and are never used to sign.

`reviewPreflight` always returns unavailable/authority:none/decoded_action:null, including when structural comparisons pass. `recordReview` can persist those results into a **new review-only operational-mode** M1 Store; do not pass any accepted/live store. The existing CLI/policy are unchanged. Draft caps are proposals for review, not spend authorization. See the design's explicit gaps for real observation, decoding, runtime state, finite reservation, rent/CPI effects and authority use.

The new public manifest hash is separate from old accepted evidence. Full owner-claimed day-two signatures are kept as unverified public history; no A1 re-finalization/re-settlement/funding is proposed. All accepted M1/M2/P30 files and old zero-signature stores remain protected by before/after hashes.

Evidence: `evidence/tests.tap`, `evidence/fixtures.json`, `evidence/ledger.json` and the preservation/validation summaries. Existing Rust bridge artifacts were reused as accepted evidence only; there is no Rust build or broad campaign rerun in this package.
