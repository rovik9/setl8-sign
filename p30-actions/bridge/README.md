# Fixed BTC devnet signer bridge

This is the current additive implementation for Origin review. The historical `../preflight.mjs` remains an independent review-only refusal checkpoint. Main `src/`, accepted M1/M2/P30 stores/proofs and old SDK/runtime pins are unchanged.

The bridge implements actual typed dev6 validation, exact-message transport, atomic one-account/two-job accounting, unsigned revision fencing, independent fixed-source observation, persistent provider policy, exact-packet reconciliation and gated key custody. **Real acquisition and authority are OFF; the official store does not exist.**

Start with `REPORT.md`, `ORIGIN_HANDOFF.md`, `contract.d.ts`, `first-run-policy.json` and `evidence/validation.json`.

Safe current status command:

```sh
node /Users/rovik/Documents/setl8-sign/p30-actions/bridge/cli.mjs status
```

The separate CLI also defines `prepare`, `release`, `reconcile` and `recover-signature` over bounded stdin JSON. It has no URL, DB, key, program or store-directory override. These modes require their concrete reviewed bootstrap pins; `release` additionally requires the sealed human semantic grant. There is no send-transaction command.

The first run is BTC0, one fresh2.5K account, Market1 with min/step200 and max10,000 units (0.01 BTC), whole Close2/wire target0/qty0. At most two post_journal jobs reserve10,000 lamports each; priority/rent0; proposed run<=60min plus human deadline. Phase/payout/ETH/SOL and A1 are excluded. Four unsigned-only revisions/job are retained and fenced; possible signing or unknown submission prohibits replacement.

New scoped offline checks only:

```sh
node --test p30-actions/bridge/bridge.test.mjs p30-actions/bridge/revision.test.mjs p30-actions/bridge/rpc-transport.test.mjs p30-actions/bridge/cli-failure.test.mjs
```

The recorded consolidated result is27/27, followed by the relevant5/11/7-group subset rechecks after final DTO, exact-receipt and bounded-number corrections; these remain the same27 distinct groups. The existing accepted campaigns are not prerequisites to rerun. The raw historical image captures used by the offline cap/image fixture are public files already supplied by Origin; no test performs network acquisition or operational key access. Synthetic A1 bytes are ABI-only and never enter the signer job store.

After uncertain release or lost output, call `recover-signature` with exactly `{identity}`. It reads the fixed store and returns the original verified signature and exact packet or `UNKNOWN`. It makes zero provider calls, performs zero writes, and requires neither a key nor a live lease. Reconcile the original Market identity before admitting Close.

Six additional resolver and signature recovery groups passed, bringing the distinct offline total to 33. The positive packet checks use a disposable key for verification and a mocked CLI response for delivery. Real read-only store checks cover restart and wrong identity.

The whole Close wire uses target nonce 0. The reservation separately requires the exact finalized Market nonce 1 and its matching journal head. The corrected bundle passed all 33 offline groups in `evidence/tests-whole-close-wire.tap`.

Market and Close each require a separate detached human approval for one exact semantic job. The Market grant requires no Close reference. Close binds the original finalized Market identity and the grant digest recorded at Market release. Both stages share the immutable run deadline, cohort, account, trader and quantity and fee ceilings. The stage approval expires independently, so a valid Close grant can follow an expired Market approval within the original run deadline.

The backend first calls `stage-grant-readiness` with the committed semantic lookup, then compiles and calls `grant-readiness` with the unchanged prepare envelope. The first check is advisory. The second resolves the fixed backend source and verifies the current lease, context and detached approval before the backend claims release. Both return the grant digest and stage expiry on success. `release` accepts exactly `{prepare, grant_sha256, expires_at_ms}` and compares both values against the verified grant before release starts. See `contract.d.ts` for the exact DTOs.

The staged grant revision passed all 35 offline groups. The positive approval signature fixture uses a disposable human key. Both CLI readiness checks were exercised with the default-off bootstrap.

The reviewed static public bootstrap is installed. It binds the human verification public key, the independently hashed gateway executable, backend source profile and the two fixed RPC URLs. The custody config digest and run-specific observation-plan pin are pending. The signer store is absent. The signer accepts at most 64 read calls and 32 per operator, so the backend draft at 72 and 36 must be reduced before sealing the run plan. The separate 60-second pre-purchase window still needs its explicit GO and the custody readiness prerequisite in the backend recipe. This static change passed all 16 affected offline checks.
