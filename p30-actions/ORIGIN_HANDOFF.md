# Origin handoff: finite P30 signer review

**Review package complete; live authority context is not ready. Actual DEVNET execution/settlement remains a separate unfinished integration.**

Read `REPORT.md` for the result and `DESIGN.md` for exact prerequisites. Entry point `preflight.mjs` is review-only, always unavailable, with no SDK action decoder, key custody, approval switch or service activation. All four action names are untrusted purpose claims over opaque fixture bytes.

Accepted checks: six groups passed; latest fixtures 45 cases (5 structural matches still unavailable, 40 refusals); latest two operational stores have zero signatures/SIGNING_STARTED. All 142 protected files unchanged. Checks were reused on resume; raw TAP provenance is explicit in `evidence/validation.json`.

Next authorized work after Origin reviews the immutable SDK dev6 candidate: inspect its typed decoder/account/result and full-packet/message boundary, then bind one actually eligible canonical account/job/head/current-fence context. Required independent observer, atomic finite run/count/budget/expiry/reconciliation and semantic runtime mapping remain absent. A separate concrete human-approved authority-use plan must precede key access or real signing/submission. Do not treat review caps or supplied context as authority.

Proposed limits remain unapproved: one account, <=2 canonical journal batches plus <=1 mutually exclusive phase action (<=3 total), fee 10,000 lamports/message and 30,000/run, priority 0, evaluator rent 0, freshness <=15 seconds, legacy only. Stop on an unsupported branch or state. No practice fallback, private canonical/runtime workaround or extra funding.

A1 is excluded as owner-claimed completed. Selected day-two history is archived but not independently chain-verified here; do not repeat finalization/settlement/funding. Manifest SHA `d6272ac2e7f84fcdb904490bf1c9935de117313f0771a56ceee86365363651fd` is reference metadata, not live context.

No authority key reads/signing/submission, candidate build/import, Rust build, canonical/vendor edits, deployment, commit or push. Final source/report hashes are supplied to Origin and recorded in `evidence/source-manifest.json`.
