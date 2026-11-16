# Origin handoff: BTC signer bridge

Implementation is frozen for source review, **not activated**. See `REPORT.md` for exact trust boundaries and `evidence/source-manifest.json` for file hashes. Source digest `cd23c9448aea3bf15c9b278716d257d8d991f0bdcaa1c55d5a48cb833804ef51`; policy `bc15ee26b9ff8ac83b96aaf5f8e38d2c0a64daf16ba56f0dc88956753d653c01`.

- Entry point: `node22 /Users/rovik/Documents/setl8-sign/p30-actions/bridge/cli.mjs status|prepare|release|reconcile`. Bounded strict stdin/JSON stdout; fixed namespace `data/devnet-rehearsal`; no caller overrides. Status confirms namespace absent.
- Initial authority scope is only BTC Market1 (200-unit min/step, <=10,000 units/0.01BTC), whole Close2/wire target0/qty0, exactly two post_journal jobs, one genuine2.5K account/trader. Fees<=10k/tx20k/run; priority/rent0; proposed run<=60min/human deadline. No phase/payout/admin/ETH/SOL/A1 actions.
- Actual reviewed dev6 typed instruction/state adapter is wired to the unchanged exact-message parser and SDK event/proof hash. Distinct SOURCE7ac… / NPM ac706… identities are preserved; serialized Rust message bytes are not recompiled for signing.
- Freshness is separated: retained valid committed source evidence can publish later; current chain/lease/blockhash/context remains strict. Authenticated finalized Clock lag blocks retryably without poisoning a job or rewriting time.
- Atomic unsigned revisions preserve every message and obsolete old attempts; after RELEASE_STARTED/SIGNED/UNKNOWN/finality there is no blockhash substitution/timeout recycling. Reconciliation requires the exact retained signed packet.
- Shared per-operator one-in-flight/1s pacing, lossless UTF8/duplicate-rejecting parser, measured3MiB complete response cap, raw/status/headers/Retry-After persistence and restart-safe denial/backoff are implemented. No retry/rotation/backend fallback.
- Post-release/result-write/reconciliation exceptions return retained-identity unknown/reconciliation-required. Missing grant fails before source/key access. The final correction's four injected failure fixtures are retained.

Validation:27 new consolidated groups passed; relevant5/11/7 subsets rechecked after final alignment/recovery/parser corrections;28 syntax checks;21 latest fixture stores audited read-only with0 actual signatures. One explicit internal release-start simulation tests UNKNOWN recovery. All142 protected files and85 SDK package files unchanged. No operational key/RPC/sign/submission, SDK/Rust build, deployment, commit or push.

Frozen counterparts: signing-work48b64b3918b008475cf30fdd26c422bfb555ac0b204d8e2465203535e6d09304; chain-evidenceaa55f119d449306a33c45ef0afc90d0ff99afd1f2973b8c0d732935f038bee6e; runtime-pin27bfe9011f375831c59a45b8205b4e278c8c13fdde93155a5ba797dab292dd59; SDK review2a505c8c54ff93ffb2710804b0a7c1a770c186de2a7238906804c45a98827ad0.

Current blockers are concrete activation inputs: reviewed backend executable/source-profile + reviewed DB-owned evidence producer, reviewed fixed RPC URLs, bounded read-only GO, and separately approved exact stage grants under the reviewed human key and custody configuration. No private path is selected here. Actual app-live BTC execution is not claimed. Origin should review this bundle and then coordinate the controlled source/consumer/browser checks before the final human authority step.

After uncertain release or lost output, call `recover-signature` with exactly `{identity}`. It reads the fixed store and returns the original verified signature and exact packet or `UNKNOWN`. It makes zero provider calls, performs zero writes, and requires neither a key nor a live lease. Reconcile the original Market identity before admitting Close.

Six additional resolver and signature recovery groups passed, bringing the distinct offline total to 33. The positive packet checks use a disposable key for verification and a mocked CLI response for delivery. Real read-only store checks cover restart and wrong identity.

The whole Close wire uses target nonce 0. The reservation separately requires the exact finalized Market nonce 1 and its matching journal head. The corrected bundle passed all 33 offline groups in `evidence/tests-whole-close-wire.tap`.

Market and Close each require a separate detached human approval for one exact semantic job. The Market grant requires no Close reference. Close binds the original finalized Market identity and the grant digest recorded at Market release. Both stages share the immutable run deadline, cohort, account, trader and quantity and fee ceilings. The stage approval expires independently, so a valid Close grant can follow an expired Market approval within the original run deadline.

The backend first calls `stage-grant-readiness` with the committed semantic lookup, then compiles and calls `grant-readiness` with the unchanged prepare envelope. The first check is advisory. The second resolves the fixed backend source and verifies the current lease, context and detached approval before the backend claims release. Both return the grant digest and stage expiry on success. `release` accepts exactly `{prepare, grant_sha256, expires_at_ms}` and compares both values against the verified grant before release starts. See `contract.d.ts` for the exact DTOs.

The staged grant revision passed all 35 offline groups. The positive approval signature fixture uses a disposable human key. Both CLI readiness checks were exercised with the default-off bootstrap.

The reviewed static public bootstrap is installed. It binds the human verification public key, the independently hashed gateway executable, backend source profile and the two fixed RPC URLs. The custody config digest and run-specific observation-plan pin are pending. The signer store is absent. The signer accepts at most 64 read calls and 32 per operator, so the backend draft at 72 and 36 must be reduced before sealing the run plan. The separate 60-second pre-purchase window still needs its explicit GO and the custody readiness prerequisite in the backend recipe. This static change passed all 16 affected offline checks.
