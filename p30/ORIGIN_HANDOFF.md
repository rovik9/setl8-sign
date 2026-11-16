# Origin handoff: P30 signer authority-boundary readiness

Completed the focused signer-only milestone. Contract: `/Users/rovik/Documents/setl8-sign/p30/BACKEND_READINESS.md`. Full report: `/Users/rovik/Documents/setl8-sign/p30/REPORT.md`.

- Read the coordination checkpoint, SDK P30 proposal and owner public deployment JSON. The owner hash matches `ccce15b4f0d25b5e6a93c43813f0d553cae4c02ea6cd702de54c3ea5aa4ecf54`. Used only selected public tuple fields; no evaluator object/key-path import and no key file opened. No fresh RPC or deployed-attestation claim.
- Purchase `open_account` belongs to the **trader wallet**, not this evaluator signer. P30 unsigned purchase/account-read scope does not accept a journal runtime/profile. Existing historical pins and `OperationalResponseV1` remain unchanged and unavailable/signature:null.
- Added isolated profile/authority-confusion regressions: **6 groups, 18 recorded scenarios pass**; zero fixture or operational signatures, no durable signing starts for negative cases. Purchase packets, evaluator-as-purchase-payer, admin/public-key/context claims, actual P30/arbitrary program IDs, proposed profiles, missing identity/sequence and stale evidence do not gain operational authority.
- Preserved **105 pre-P30 signer files** byte-for-byte, including M1/M2 reports/evidence/stores and Origin's review store. No M1 full suite, Rust rebuild or broad M2 campaign. Reused existing code and accepted evidence.

Validation: `/Users/rovik/Documents/setl8-sign/p30/evidence/validation.json`; full scoped log/results in the same directory. The readiness contract gives eight exact future journal gates: reviewed purpose-specific runtime/SDK/deployment; authenticated backend/environment; fresh independent identity/config/deployment; fresh journal state and exact canonical work; blockhash/fee/lookup evidence; live fence/reservation/reconciliation; custody/dead-man policy; separately authorized original-message transport and finality.

The historical fixture's synthetic genesis handling is documented honestly: labeling devnet genesis bytes as synthetic localnet may pass fixture inspection, but still cannot grant any operational authority. No accepted signer policy was changed. No service activation, actual submission, key import, SDK/vendor/canonical edit, runtime workaround, deployment, commit or push occurred. Ready for scoped Origin review.
