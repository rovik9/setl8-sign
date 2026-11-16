# BTC signer bridge: frozen offline implementation handoff

**2026-11-04 — implementation submitted for Origin source review. Acquisition and authority remain OFF.** The fixed CLI, real dev6 typed adapters, durable policy/revision store, two-operator transport, reconciliation and gated custody are assembled. No actual app-to-chain BTC execution or settlement is claimed by this handoff.

Source digest: `cd23c9448aea3bf15c9b278716d257d8d991f0bdcaa1c55d5a48cb833804ef51`.
Policy fingerprint: `bc15ee26b9ff8ac83b96aaf5f8e38d2c0a64daf16ba56f0dc88956753d653c01`.
The exact file lists and artifact hashes are sealed in `evidence/source-manifest.json`; the digest basis is SHA256 of UTF8 JSON.stringify of the sorted source path → SHA256 object. This source set excludes runtime data, public evidence inputs and future acquisition/authority plan files. Bootstrap pins are part of the reviewed source configuration.

## Exact first-run scope

| Constraint | Frozen implementation |
| --- | --- |
| Asset / actions | BTC market0 only; post_journal only. ETH/SOL and every phase/payout/admin action remain outside this signer scope. |
| Account | One genuinely purchased, source-authenticated account/trader in the fixed P30 profile; first-run context declares2,500,000,000 micro account size. Actual account remains unset pending the concrete run. A1 is excluded. |
| Market | Reference/nonce1, target0, initial finalized chain sequence0; positive quantity in steps/minimum200, ceiling10,000 canonical units =0.01 BTC. A smaller armed producer/human ceiling also applies. |
| Whole Close | Reference/nonce2, wire target nonce0, quantity0; exact retained Market1 receipt and independently finalized matching head required. |
| Jobs / revisions | At most two canonical journal jobs. At most four unsigned revisions per job, all retained; references1/2 never increment. |
| Fees / rent | Proposed <=10,000 lamports per message, <=20,000 reserved per run; priority0 and evaluator-funded rent0. Final real fee/simulation review is still required. |
| Time | Proposed run <=60 minutes and the human deadline; each transaction context/lease/blockhash and <=15-second chain observation remain independently current. |
| Canonical output | Exact retained batch bytes; SDK enforces1..8 events/<=3 proofs; explicit canonical CU and full1,232-byte transaction packet bound. No batching fallback or altered event/time/price. |

The small machine-readable policy is `first-run-policy.json`, also included in the policy fingerprint. Canonical free-margin/notional/session/source validation belongs to the accepted backend worker **before admitting a new input**. This signer verifies the real signed intent, exact durable job and trusted source policy; its structural SDK checks do not constitute economic replay.

## Delivered components and trust boundaries

| Component | Concrete behavior |
| --- | --- |
| `cli.mjs` / `configured.mjs` | Fixed `status / prepare / stage-grant-readiness / grant-readiness / release / reconcile / recover-signature` entry points. Bounded strict JSON stdin/JSON stdout; no caller DB, URL, program, key, environment or store-directory override. Sole official namespace is `bridge/data/devnet-rehearsal`. It has not been created. |
| `dev6.mjs` | Separately hash-addressed approved NPM artifact. Verifies all85 package files before importing compiled code. Reuses existing locked web3.js1.98.4/buffer6.0.3; no install, rebuild or old dependency repin. |
| `dev6-decoder.mjs` | Calls actual p30Actions.prepare/validateInstruction, compares exact application bytes, ordered addresses and effective aggregate privileges, then rehashes every journal event/proof using the SDK. Original Rust-produced serialized message is preserved, never replaced by a TypeScript recompilation. |
| `dev6-state.mjs` | Derives fixed-profile PDAs from SDK-decoded trader/challenge/size, authenticates seven raw records, real finalized Clock, BTC min/step and full linked BPF Program/ProgramData images. Checks simulated payer debit equals the exact network fee. |
| `backend-map.mjs / backend-source.mjs / chain-evidence.mjs` | Fixed marked owner CLI, exact immutable work/evidence refs, original byte rehashes, trader Ed25519 wallet packet verification, exact ns retention/conservative ms floor, original purchase/genesis body and raw capture/params validation. Missing public evidence is blocked, never fabricated. |
| `store.mjs` | Reuses M1 parser/decision/audit machinery in a separate store, atomically adding one-account slots, revisions and immutable lifecycle history. Local SQLite atomicity does not extend across the external backend database. |
| `rpc-json.mjs / rpc-transport.mjs / provider-state.mjs` | Bounded duplicate-rejecting strict-UTF8 parser, exact unsafe/decimal numeric lexemes, shared per-operator one-in-flight fence and >=1s start pacing; full bounded response/status/headers retained. Persistent denial/backoff and no automatic retry/rotation/backend fallback. |
| `receipt-observer.mjs / reconcile.mjs` | Two named operators must return the original exact signed packet, successful finalized transaction, exact fee-only payer debit and matching current head/images. Unknown without the stored original signature/packet remains blocked. |
| `custody.mjs / cli-runner.mjs` | Concrete finite semantic grant gate, fixed configured evaluator/file policy, durable release-start before key use, signature verification/store before return, and conservative unknown handling across release/result-write/reconciliation failure. No submission path. |

Only service-owned fixed adapters may supply trusted work, genesis/images/account/fee facts or typed SDK output. Request JSON contains references and serialized message bytes, not evidence/approval booleans. The authoritative source resolves, independent observations and SDK checks run, then the backend is asynchronously re-resolved immediately before local reservation or release. A fresh recheck is explicitly not a cross-database held transaction; its lease/fence provenance remains a reviewed dependency.

The fixed backend executable returns original evidence through `dev3000 resolve-chain-evidence`. The signer sends a strict digest reference of at most 1,024 bytes and hashes verbatim stdout before parsing. Caps are 65,536 bytes for origin and capture records, 8,192 for params, and 6,291,456 for archived responses. Capture records bind operator, method, status, timestamp and payload hashes. The signer verifies original purchase signatures, typed purchase instructions, two finalized transaction and status links, and SDK genesis identity. Fresh observations retain the separate 3 MiB RPC cap.

## Semantic grant, unsigned refresh and exact recovery

Market and Close each require a separate detached human approval for one exact semantic job. The Market grant requires no Close reference. Close binds the original finalized Market identity and the grant digest recorded at Market release. Both stages share the immutable run deadline, cohort, account, trader and quantity and fee ceilings. The stage approval expires independently, so a valid Close grant can follow an expired Market approval within the original run deadline.

Fresh blockhash compilation is allowed only for an unsigned revision of the **same** durable semantic job, with a current monotonic prepared fence. Each revision retains the complete message/context/hash. The atomic state machine marks prior revisions OBSOLETE, keeps one job slot/full fee reservation and refuses a changed intent, payload, stage, run/account or historical reference.

Once RELEASE_STARTED exists, a signature is stored, an outcome is unknown, or the original transaction finalized, a new blockhash/revision is prohibited. Expiry never frees that slot or budget. Restart converts incomplete release-start to UNKNOWN. Reconciliation binds the original packet; it does not infer a missing signature from a head or sign again to recreate it. An already finalized exact retry returns the immutable recorded proof locally, without acquisition, a current signing lease, or a renewed authority grant.

The base M1 decision row retains its operational-unavailable storage guard; the separate bridge records policy eligibility and its explicit release lifecycle. This does not activate the historical main service. The real key reader runs only after the sealed grant, source/fence/context checks and durable release boundary. Key/public-key verification and owner/permission/no-symlink checks are implemented; secret buffers are cleared without claiming hardware-backed custody or guaranteed VM-memory erasure.

If release, reconciliation or result delivery is uncertain, the response retains identity/message hash and reports `reconciliation_required / signature_status:unknown / submission:unknown / automatic_resign:false`. Broken stdout falls back to recovery metadata on stderr. It does not overwrite the original packet/state with a false `signature:null, not_performed` conclusion. Known pre-grant denial stays not_started/not_performed.

## Time and provider policy

The15-second BTC source rule guards NEW input admission/commit. An already committed valid prefix can be published later from retained evidence with a new signing context; source GO expiry is not reused as transaction-context expiry. A lagging authenticated finalized Clock produces WAITING_FOR_FINALIZED_CLOCK before reservation, without host-time substitution or event restamping.

Each operator's requests are serialized and paced using the same official SQLite lane across signer processes/jobs. Different operators may run concurrently. A pending read from a crashed process remains fenced; no new namespace/job resets it. HTTP403/429 persist a manual block; Retry-After is retained/honored.503/transport/parse failures record bounded backoff. No automatic HTTP retry, alternate URL, provider rotation or backend acquisition fallback is implemented. Fresh observations cancelled by a peer failure are awaited/recorded rather than left running in the background.

The response cap is measured **3MiB**. Exact existing combined20-account captures were1,871,547 and1,871,540 bytes, with both complete862,749-byte lev and535,757-byte vault ProgramData. Both image/link/hash checks pass offline, leaving1,274,181 bytes headroom for the fixed14-account observer set. Truncation is retained as bounded error evidence and never waives image validation. These captures are historical, not fresh attestation. The separate read plan is absent; proposed hard read ceilings are64 total/32 per operator, with no reset across jobs/restart.

## Frozen artifact and wire identities

| Artifact | SHA256 |
| --- | --- |
| Origin SDK review | `2a505c8c54ff93ffb2710804b0a7c1a770c186de2a7238906804c45a98827ad0` |
| Approved dev6 SOURCE archive used by Rust producer | `7ac5a6b5f65b45a85c5911e697058cadc362a5cf5ebe6989a988c2522bdde9b2` |
| Approved dev6 NPM artifact used by this TS adapter | `ac7067ccd66c3462456c7daaf6e357c81ef086dec9ad761fd6a564d00bec62db` |
| dev6 descriptor | `00d100163f8d246156d4419cae7ba972ae2b005828069aa359693a543c9a517e` |
| Backend signing-work wire | `48b64b3918b008475cf30fdd26c422bfb555ac0b204d8e2465203535e6d09304` |
| Backend chain-evidence wire | `aa55f119d449306a33c45ef0afc90d0ff99afd1f2973b8c0d732935f038bee6e` |
| Accepted runtime-pin bytes | `27bfe9011f375831c59a45b8205b4e278c8c13fdde93155a5ba797dab292dd59` |

Source and NPM hashes remain in distinct DTO fields and share only the reviewed profile/descriptor/cohort. Old12f3 chain wire and earlier e929 work wire are superseded for this consumer. No old runtime/dev4/dev5/vendor pin was changed. The current public deployment manifest remains d6272ac2e7f84fcdb904490bf1c9935de117313f0771a56ceee86365363651fd; fixed evaluator public key is9kSc8VXbUgRKwxcVaqBPnraZzE5eLT2cGP8bcqy7Kpb7.

## Validation and retained evidence

- The consolidated NEW bridge suite passed27 groups,0 failures. After the required final DTO alignment, its relevant existing5-group revision/intent/Clock/SDK subset passed again. The same relevant11-group recovery/policy subset and7-group transport subset also passed after the final exact-receipt and bounded-number corrections. These are rechecks of the same27 groups, not additional distinct groups. Full TAP captures are `evidence/tests-consolidated.tap` and `tests-final-alignment.tap`.
- All28 bridge JavaScript files passed syntax checks. Original accepted M1/M2/P30 campaigns, the old six-group refusal checkpoint and SDK/Rust campaigns were reused, not rerun.
- Read-only audit of21 latest fixture stores: integrity okay,0 configured-evaluator signatures,0 native SIGNING_STARTED/FIXTURE_SIGNATURE records. One explicitly internal role simulation records a release-start and proves restart → UNKNOWN; it never used an operational key or real reviewed adapter.
- All142 protected pre-bridge files remain byte-identical; all85 approved vendored package files match. The shared wire/runtime/review hashes match the current frozen counterparts.
- Failure fixtures cover atomic rollback, two-process account competition and provider fencing, exact immutable bytes/dedup, unsigned refresh/obsolete fencing, possible-release replacement refusal, min/step/ceiling/nonces, stale/mismatched identities, finalized Clock wait, lossless numeric/duplicate/UTF8 bounds, denial persistence, and post-release/result-write recovery.
- The SDK's synthetic A1 ABI fixture is isolated to typed decoder tests. It is not economic replay, not a signer reservation, and never a transaction proposal. A1 is excluded everywhere operational. Origin's separately two-operator-verified200 test-USDC history does not prove this new app-live path.
- No operational key read/use, actual RPC request, configured-evaluator signature, chain submission, SDK/Rust rebuild, deployment, commit or push occurred. Disposable in-memory crypto and mocked service/provider fixtures are explicitly labelled.

## Exact readiness remaining

The official store is absent. The static source and RPC pins are installed. The run-specific read approval and custody configuration remain pending.

This package is ready for Origin's source/contract review and later controlled consumer/service/browser integration checks. It is not a claim of successful live-network or operational-key validation. Routine independent signer implementation is complete for this handoff; real source acceptance and the final human authority step remain outside this unarmed offline result.

RPC request/response semantics were checked against the primary [Solana getFeeForMessage](https://solana.com/docs/rpc/http/getfeeformessage), [simulateTransaction](https://solana.com/docs/rpc/http/simulatetransaction) and [isBlockhashValid](https://solana.com/docs/rpc/http/isblockhashvalid) references. The loader offsets and Clock layout use the published [loader state source](https://docs.rs/solana-loader-v3-interface/latest/src/solana_loader_v3_interface/state.rs.html) and [Clock definition](https://docs.rs/solana-clock/latest/solana_clock/struct.Clock.html). Reading documentation made no chain RPC requests.

After uncertain release or lost output, call `recover-signature` with exactly `{identity}`. It reads the fixed store and returns the original verified signature and exact packet or `UNKNOWN`. It makes zero provider calls, performs zero writes, and requires neither a key nor a live lease. Reconcile the original Market identity before admitting Close.

Six additional resolver and signature recovery groups passed, bringing the distinct offline total to 33. The positive packet checks use a disposable key for verification and a mocked CLI response for delivery. Real read-only store checks cover restart and wrong identity.

The whole Close wire uses target nonce 0. The reservation separately requires the exact finalized Market nonce 1 and its matching journal head. The corrected bundle passed all 33 offline groups in `evidence/tests-whole-close-wire.tap`.

The backend first calls `stage-grant-readiness` with the committed semantic lookup, then compiles and calls `grant-readiness` with the unchanged prepare envelope. The first check is advisory. The second resolves the fixed backend source and verifies the current lease, context and detached approval before the backend claims release. Both return the grant digest and stage expiry on success. `release` accepts exactly `{prepare, grant_sha256, expires_at_ms}` and compares both values against the verified grant before release starts. See `contract.d.ts` for the exact DTOs.

The fixed private `authority/` directory stores `authority-market-plan.json` and `authority-market-plan.sig`, and the corresponding Close pair. A trusted installer publishes complete files exclusively and publishes the signature last. It retains the Market pair for the run. The detached signature is Ed25519 over the UTF-8 domain `setl8-p30-stage-grant-approval-v1`, one NUL and the 32 raw SHA256 bytes of the verbatim grant JSON. The signature file is 128 lowercase hex characters followed by LF. The reviewed human verification public key is pinned. The custody config digest remains unset. The custody config and evaluator key are only read after durable release-start.

The staged grant revision passed all 35 offline groups. The positive approval signature fixture uses a disposable human key. Both CLI readiness checks were exercised with the default-off bootstrap.

The reviewed static public bootstrap is installed. It binds the human verification public key, the independently hashed gateway executable, backend source profile and the two fixed RPC URLs. The custody config digest and run-specific observation-plan pin are pending. The signer store is absent. The signer accepts at most 64 read calls and 32 per operator, so the backend draft at 72 and 36 must be reduced before sealing the run plan. The separate 60-second pre-purchase window still needs its explicit GO and the custody readiness prerequisite in the backend recipe. This static change passed all 16 affected offline checks.
