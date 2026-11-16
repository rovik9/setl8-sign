# P30 signer deployment/authority readiness milestone

This focused milestone adds a public reference projection, authority-confusion regressions and a narrow backend readiness contract under `p30/`. Existing M1/M2 remain accepted local foundations and operational signing stays unavailable. The work followed Origin's reactivation request; no routine implementation choice required human input.

## Inspection and conclusions

Read Origin's `coordination/state.json`, SDK `docs/P30_DEVNET_PROFILE_PROPOSAL_2026-10-31.md`, the owner public `handover/devnet-deployment.json`, and the existing signer parser/policy/fixtures/audit/integration contracts. The owner JSON hash matches the handoff recorded by Origin and the SDK proposal: `ccce15b4f0d25b5e6a93c43813f0d553cae4c02ea6cd702de54c3ea5aa4ecf54`. Source reference hashes are retained in `evidence/reference-hashes.json`.

Only a selected public projection was used: genesis, program IDs/image hashes/sizes, public admin identities, selected config/PDA references, test mints and the null lookup-table entry. The evaluator object and all key paths were excluded from the projection and no referenced key file was opened. The public JSON itself was parsed as requested; excluded fields were not treated as configuration or authority. No new RPC/chain observation was made, and historical SDK observation/PDA evidence was reused as attributed proposal context rather than rerun.

App purchases are trader wallet Solana signatures. They are separate from off-chain signed trading intents and from future evaluator journal signatures. The proposed P30 purchase/account-read candidate cannot authorize journal posting, admin actions or production key use. Historical SDK 0.1.0-dev.4 / setl8-sdk-dev-v1 and runtime 2c70883ac805f02844530cab5989a98f769ef73e remain unchanged. The combined runtime/SDK journal handoff is still deferred.

`BACKEND_READINESS.md` describes the exact separation and eight remaining gates: purpose-scoped release acceptance; authenticated service/environment identity; fresh trusted account/config/deployment evidence; fresh sequence/hash and exact canonical work; blockhash/fees/lookups; current fencing/reservation/reconciliation; custody/dead-man policy; and separately authorized original-message transport/finality. It reuses the existing request envelope and introduces no endpoint, runtime substitute or signing-profile activation.

## Changes

- `public-reference.json`: strictly selected owner-declared tuple, explicitly reference-only and without evaluator/key-path imports.
- `authority-boundary.test.mjs`: focused regression checks against unchanged M1 parser/policy/store/fixture signer.
- `check.mjs`: bounded syntax/test runner plus pre/post accepted-baseline hash checks.
- `BACKEND_READINESS.md`: current purchase/journal/admin boundary and exact future backend integration prerequisites.
- `evidence/`: reference hashes, preservation proof, scoped logs/results and retained isolated fixture/operational stores under `data/`.

No existing source/package/policy/vendor file was changed. Root graph navigation is regenerated AST-only as required. No SDK candidate was imported or re-exported, no Rust target was rebuilt, and no M2 campaign or full M1 suite was rerun.

## Focused validation

Command: `node p30/check.mjs` — **6 groups passed, 18 recorded scenarios, zero failures**. Syntax checks pass. The first development run exposed stronger existing `INVALID_FIELDS` reasons than the new assertions expected for incomplete/extra context. Only the new test expectations were corrected; no accepted policy behavior was changed.

Coverage includes unsigned SDK purchase messages and full transaction packets; generated trader signer identity; a synthetic P30-program retarget; purchase instructions with the evaluator public key as payer; P30/arbitrary journal-program substitutions; admin instructions and public admin-key claims; unsupported approval/context body fields; proposed profile/version and actual tuple confusion; missing account identity or sequence; stale chain evidence; backend-provided provenance; and unavailable source-adapter behavior. Negative fixture-signing attempts never reach the durable signing-start state. **Zero fixture signatures and zero operational signatures were created.**

The historical source fixture remains structurally inspectable. A special case documents that nonzero devnet genesis bytes under a synthetic localnet label can pass fixture-only inspection; they still provide no real identity evidence and operational output stays unavailable/signature:null. This is explicitly covered rather than represented as deployed-profile approval.

Primary validation evidence is `evidence/validation.json`, `evidence/check.log` and `evidence/regression-results.json`. It includes exact synthetic request bytes and specific refusal reasons, separately from the public handoff projection; there are no new network observations. The original M2 retained results and executable were not exercised or rewritten.

A subsequent read-only audit of all 12 new stores verifies 16 refused fixture decisions, 19 unavailable operational decisions, **zero signing-start events and zero signatures**. Each store's integrity and audit tip are retained in `evidence/preservation-and-audit.json`. No test campaign was repeated for that read-only check.

The preservation snapshot covers **105 pre-P30 signer files**, including the accepted M1/M2 reports/evidence, existing fixture stores and Origin's review store. Pre/post hashes match. The historical SDK loader verified its existing 51 source/dist files during the focused tests. The new tests do not relax that loader if concurrent SDK candidate work changes accepted artifacts.

Required AST-only graph maintenance completed with 424 nodes, 783 edges and 26 communities; no semantic API call or dependency update was used.

All implementation and evidence writes stay in the signer repository. No backend database/service, deployment, operational key, chain submission, key import, real-authority signature, policy relaxation, SDK/vendor/canonical edit, commit or push occurred.
