# Finite P30 signer policy: review checkpoint

The review-only transaction policy and fixture package is complete. **It does not make the actual DEVNET Market/Close → canonical journal → configured evaluator → claim/keeper settlement journey work. Operational signing remains unavailable.** Practice is not a substitute for the requested actual journey.

The additions are isolated to `p30-actions/`. The accepted M1/M2/P30 source, historical identity pins, fixture stores and evidence remain unchanged: **142 protected files checked, zero changed or missing**. No SDK candidate, canonical runtime or vendor source was modified, built or imported.

## Delivered behavior

The preflight reuses the accepted exact-message parser and durable decision store. It compares complete bytes and hash, ordered instructions/accounts and aggregate privileges against a synthetic review plan. The context bridge binds exact devnet genesis, both program image hashes, config/ruleset, configured evaluator, one account, journal sequence/head, blockhash/height, freshness and proposed fee/ordinal bounds. Changed bytes, context, holder or purpose under the same durable identity conflict; retries and restart retain the unavailable decision.

There is no action decoder in this package. Application bytes are deliberately opaque and purpose names are untrusted claims. Five permanent blockers mean even matching structural inputs return `unavailable`, `authority:none`, `signing_enabled:false`, `decoded_action:null`. There is no approval toggle or connection to the existing service/CLI.

## Proposed finite scope, awaiting review

One explicitly selected eligible account; at most two canonical journal batches and one mutually exclusive confirm_pass/reject_pass/report_fail outcome, at most three messages. Proposed ceilings are 10,000 lamports per transaction, 30,000 per run, zero priority fee, zero evaluator-funded rent and 15-second evidence freshness. Legacy messages only. These are review proposals, not spending approval or authoritative enforcement of chain/CPI effects.

The review ordinal and claimed prior fees do not implement an atomic global count or budget. Zero rent excludes any actual branch requiring account-creation rent until its ABI, state and cost are separately reviewed. Purchase, transfer, mint, funding, claim, keeper, upgrade and admin instructions are outside this policy.

## Validation and preservation

- Node v22.23.2; both focused syntax checks passed.
- Six focused groups passed, zero failures. The completed checks were reused on resume; no repeat test campaign or Rust build.
- Latest fixture evidence contains **45 cases: 5 matching structural contexts still unavailable, 40 structural refusal cases**. These counts are fixture cases, not successful on-chain actions or a count of all assertions.
- Latest two stores opened read-only for audit: integrity okay, operational mode, one decision each, zero signature records and zero SIGNING_STARTED events. The review ledger retains three identity conflicts.
- All 142 protected files match the pre-work SHA-256 snapshot. Accepted P30 stores were not reopened for writes.
- No real key-file read, real authority signature, RPC request, transaction submission, candidate build/import, deployment, commit or push.

The retained `evidence/tests.tap` is the raw preceding successful six-group run. The final successful invocation was observed before checkpoint compaction; its raw stdout was not persisted. Latest `fixtures.json` includes the final prototype-name refusal cases; `validation.json` records that provenance. No later log has been fabricated or test rerun to replace it.

## Exact readiness gaps

| Gate | Required next evidence or implementation |
| --- | --- |
| Typed action semantics | Origin-reviewed immutable dev6 candidate fingerprint and exact decoder/account/result interfaces. No candidate consumption before review. |
| Canonical eligibility | One actually eligible account and approved canonical Market/Close batches, phase/request/verdict, journal head and payload/state digest; identify unsupported runtime/API state and refuse it. |
| Independent current context | Approved observation source/commitment/slot/time for genesis, images, owner/config/evaluator and account/blockhash/fee facts; caller claims and the public manifest cannot authenticate these. |
| Fenced finite run | Atomic account/run reservation, monotonic head/stage, mutually exclusive outcome, current lease/fence, exact count/budget counters, expiry and unknown-outcome reconciliation. A lease expiry cannot revoke a released signature. |
| Actual authority | Concrete exact transaction proposals and custody/release/submission plan, reviewed with human authority-use approval before any key access. No current authority approval. |
| Application completion | Backend's real Market/Close → canonical → publisher integration, and separately reviewed claim/keeper settlement scopes with independently verified outcomes. |

A message alone does not establish genesis, program image, action eligibility or actual rent/CPI effects. M1 consumes a serialized message, so the candidate's full outer transaction packet needs a reviewed signature-vector/message-extraction boundary. Those are concrete integration requirements, not a reason to relax policy or invent a runtime/decoder.

## Public reference and A1 exclusion

The public owner manifest SHA-256 remains `d6272ac2e7f84fcdb904490bf1c9935de117313f0771a56ceee86365363651fd`, generated 2026-11-02T12:25:35Z. The configured evaluator public key is `9kSc8VXbUgRKwxcVaqBPnraZzE5eLT2cGP8bcqy7Kpb7`. Exact genesis/program/image/config/ruleset values are retained in `public-reference.json` and `DESIGN.md` without rewriting older accepted pins.

A1 `A3ncHBKQRrRNKVaeH9WuhMmwZ22BNoKyeCFsxK6ZwpvU` is excluded as owner-claimed already finalized/settled. Full public receipts and the declared +200,000,000 micro-USDC balance change are archived as owner claims only; this signer performed no independent RPC verification. Do not repeat finalize/settle, mint or add funding. These receipts do not prove the requested actual application connection.

Source and document hashes are in `evidence/source-manifest.json`; preservation and ledger results are in `evidence/validation.json` and `evidence/preservation-after.json`.
