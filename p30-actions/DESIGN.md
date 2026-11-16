# Finite P30 journal/phase actions: concrete design and exact activation gap

**Design and reviewable refusal code only. No real-authority signature, key read, RPC, submission or activation is authorized or implemented. This does not make the actual app-live Market/Close → journal → phase → claim/keeper journey work.** Tests are explicitly opaque structural fixtures, not a substitute presentation of that journey.

## Direct answer: does the foundation already support this authority context?

**No.** The accepted foundation can inspect and hash complete serialized legacy/v0 **messages**, resolve supplied lookup snapshots, compare account privileges, preserve exact bytes, and persist immutable decisions/audit/conflicting-request identity. Its existing operational policy is hard unavailable. It accepts no live trusted-context adapter and cannot currently authorize the configured P30 evaluator.

| Required piece | Existing state | Exact missing work |
| --- | --- | --- |
| Exact message parsing and hashing | Independent bounded M1 parser, complete consumption, signer/program/account indices and privileges; retained Rust/Node exact-byte evidence | Reuse it; do not recompile under a signature |
| Full outer transaction packet | M1 input is the serialized message, not the outer signature-count/signature vector | Agree candidate's exact message extraction/packet checks; never treat a full unsigned packet as a message or trust parsed backend descriptions |
| P30 identities/images/configured evaluator | Historical source-ID/localnet SDK; public tuple is only reference metadata | Independent fresh identity/config/image/evaluator observer with approved source/commitment/freshness, not a caller claim |
| P30 action decoding | Current historical allowlist only post_journal/report_fail; no P30 confirm_pass/reject_pass policy | Wait for Origin-reviewed typed action candidate; do not invent discriminators/argument codecs or import/build it early |
| Runtime state/job eligibility | Deferred combined runtime/SDK handoff; no approved live lifecycle/context adapter | Reviewed mapping from existing canonical output and actual account/phase/request/journal state; refuse unsupported state/API rather than emulate it |
| Distributed replay/fencing/budget | Local exact-request/context/policy dedup and conservative fixture reservations | Current independent lease/prepared-attempt authority, finite-run reservation/counters, unknown-outcome reconciliation |
| Authority release/transport | Operational signature:null; no key custody or real transport | Separate concrete human authority-use approval and reviewed custody/release/submission path, outside this task |

The newly added `preflight.mjs` is a separate **review-only refusal preflight** and private review ledger. It never returns approval, exposes no signing callback or switch, and is not wired into `src/cli.mjs`, the backend or any service. `decoded_action` is always null. Even when all structural comparisons pass it returns `unavailable` with five unavoidable blockers: typed P30 action decoder, canonical action state, independent identity observer, finite-run fenced reservation, and authority-use authorization are not connected.

## Exact public reference, observed separately from accepted evidence

The current owner public manifest is generated `2026-11-02T12:25:35Z`, SHA-256 `d6272ac2e7f84fcdb904490bf1c9935de117313f0771a56ceee86365363651fd`. The older accepted `ccce15…` evidence remains unchanged. The selected current projection in `public-reference.json` includes only public identity fields; the only evaluator member read for this task is `public_key`. No key-file path was followed or used as configuration.

| Binding | Exact public reference |
| --- | --- |
| Genesis | `EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG` (devnet) |
| Lev | `HmkvQfgCMnihGzdZE1FTKVacZN76JS9bfEu2QBJBAdvY`; image `03b0333240a531af718f297d803d512efaf2cb5cd1edf21712e0734e179343ee` |
| Vault | `qmeDsSeK7eFSU8aNoqLFJxZstoMA3EgMrcsuMFjsF2Z`; image `ef6bbe719c466006795c43eb1cf708a9e1fec42c92b4e29e7c66a9bf61a0f15c` |
| Config / ruleset | `BySmg4NH3BJfBgZcPFSGJP3acRmqySGE2LvNk8GUF8xn` / `NFByy5LbVEvHCuEcuC1WVpZ5ModpNQb4nEXYdNhBTmj` |
| Sole evaluator / fee-payer public key | `9kSc8VXbUgRKwxcVaqBPnraZzE5eLT2cGP8bcqy7Kpb7` |
| Lookup profile | Public handoff has no table; proposed finite profile is legacy only, with no automatic format fallback |

A message does not encode cluster genesis or program image hashes. Comparing synthetic observation fields to these exact values tests binding logic; it does **not** authenticate chain facts. The review module accepts only a context explicitly labeled `synthetic-review-fixture` and rejects any attempt to relabel it as a live authority adapter. Its frozen public reference cannot be changed through an in-memory plan override.

## One-account finite plan and proposed caps

These are **proposed conservative review ceilings, not an approved operational policy or spending authorization**:

- Exactly one explicitly selected and independently observed account/PDA/origin; target remains unset for activation. Owner-claimed completed A1 is excluded. No private key is selected or provisioned by this design.
- At most two canonical journal batches, corresponding to the bounded reviewed Market and Close work, and at most one mutually exclusive phase outcome from confirm_pass/reject_pass/report_fail: at most three evaluator messages in the finite run. If existing canonical output requires more, stop and review; do not split indivisible work or invent another batcher.
- Each message contains SetComputeUnitLimit, optionally explicit zero SetComputeUnitPrice, then exactly one allowed application instruction. CU must equal the reviewed canonical job/candidate requirement and be at most 1,400,000. No heap/data-budget extras or unexplained top-level instructions.
- Priority price **0** micro-lamports/CU; per-message total network/priority fee ceiling **10,000 lamports**; aggregate run fee ceiling **30,000 lamports**; evaluator-funded rent ceiling **0 lamports**. No SOL/token transfer, mint, funding, purchase, ATA creation, claim or keeper instruction is admitted by this profile.
- The context observation interval is proposed at **15 seconds maximum**, also bounded by actual blockhash validity and the authoritative current lease. This is a review proposal, not a replacement for an approved evidence/partition policy. Context JSON is limited to 16 KiB; M1 message/packet/count/privilege bounds remain reused.

Zero rent is deliberately restrictive. A phase/failure branch that creates an account or otherwise debits rent is **outside this plan** until its actual reviewed ABI, PDA/state preconditions and concrete cost are established and a separate cap/scope is approved. A backend rent estimate, simulation or generic lamport field is not an on-chain spending cap; CPI effects/races cannot be certified from the message header. The code checks synthetic fee/rent inputs only and remains unavailable.

The code checks a 0..2 proposed action ordinal and synthetic prior-run fee claim. It does **not** implement atomic global run counters, attest fee/rent facts or reserve a real action slot. Those remain explicit hard blockers; supplying new request IDs cannot obtain authority.

## Action purpose and why it could be considered after review

Names below are scope requirements, not implemented decoders or new canonical APIs. `purpose_claim` is untrusted metadata; the same opaque fixture bytes can be labeled with any of these names and still never gain approval.

| Action | Why considered | Required semantic/context proof after candidate review |
| --- | --- | --- |
| post_journal | Append the exact canonical output for bounded Market/Close work | Exact approved payload, ascending markets, CU/format, current seq/previous hash and expected ending seq/hash; account origin/config/evaluator and all ordered PDAs/privileges match independently trusted state |
| report_fail | Report the exact canonical failure output | All journal conditions plus canonical failure reason/batch and current eligible account/phase/request state; no synthetic failure or guessed business rule |
| confirm_pass | Record an explicitly operator-reviewed current pass-request decision | Current exact account/phase/pass-request identity and journal head; reviewed verdict/preconditions from existing owner contract; no implicit lifecycle application or stale request |
| reject_pass | Reject that explicitly identified current request | Same exact current request/state binding and an authorized reason/verdict source; no untrusted backend/admin flag or arbitrary evaluator action |

Every action must require only the configured evaluator signature, with it as fee payer. The complete ordered instruction account list, aggregate signer/writable privileges and expected PDA relationships must come from the Origin-reviewed typed candidate plus independently observed origin/config. No surplus accounts, unresolved lookups, substituted programs, additional signers or unexplained instructions. Direct vault/keeper/upgrade/admin operations remain excluded even when their SDK has bindings.

The preflight presently compares raw application-data SHA-256 and complete account lists against a **synthetic** plan, without interpreting any action argument. This is useful exact-byte refusal logic; it is insufficient for semantic authorization and cannot replace the required typed decoder.

## Exact backend context and durable boundaries

Keep the existing request identity and message-only handoff unchanged: authenticated backend namespace, account/work/prepared-attempt identity, holder/epoch, exact serialized message/hash and validity height. No backend-provided parsed action, `approved` boolean, public manifest or claimed evaluator relation may grant authority. The new review-module plan/observation objects are fixture inputs, **not a new backend endpoint/schema**.

Before an actual decision the independent context must bind this exact deployment/image/config/evaluator tuple, account origin, canonical work/payload/state digest, current phase/request/verdict, journal seq/head, blockhash/height, fee/rent evidence, and authoritative live prepared fence. Preserve raw provenance/commitment/slot/time and all policy/profile versions in durable decisions. Matching addresses alone is insufficient, and neither the public owner manifest nor old replay data is fresh state.

The existing local SQLite machinery is reused only for private review decisions. Exact identity+request+context+draft-policy retries recover the same unavailable result. Changed bytes, purpose/ordinal, context or holder under that identity fail with IDENTITY_CONFLICT. Restart does not erase history. The review ledger uses operational mode specifically so its storage guard disallows signing-start/signature records.

Before real release there must additionally be an atomic finite-run reservation with monotonic stage/head, at most two journal slots and one mutually exclusive outcome, exact accumulated fee/rent budget and independently current fence. A lease transfer/expiry cannot release an already produced or possibly produced signature. Timeout is unknown; reconcile actual message/transaction/journal effects and validity before replacement. Recompiled bytes always require a new prepared attempt and inspection. No exactly-once transport is claimed.

## Actual application flow and out-of-scope authority

Trader-authenticated Market/Close must be processed by the existing canonical evaluator against approved actual account/price/config history. If its accepted runtime cannot establish a required historical/lifecycle/precondition state, fail closed and name that gap. Do not use practice balances, fake executions, private fork logic or a newly invented runtime API to make the presentation appear connected.

The configured evaluator signs only a separately reviewed exact journal/phase message after all missing gates and authority approval are satisfied. Operator-only lifecycle remains operator-only. Claim/finalize/keeper heartbeat/settlement are separate typed transaction and custody scopes; none is admitted through this journal policy. This design does not authorize those actions or an actual signing attempt.

## New A1 day-two history: observe, never repeat

The updated public JSON now claims A1 `A3ncHBKQRrRNKVaeH9WuhMmwZ22BNoKyeCFsxK6ZwpvU` was finalized and claim `71ufTEdhUJ8j7HUuyKvLSFWgtxPiL55vX7GsjYuYjCpW` paid/closed, with a 200,000,000 micro-USDC balance increase and a finalized first heartbeat. Full public signatures and original balance claims are stored separately in `owner-claimed-history.json`.

These claims were **not independently verified by this signer**; no RPC was authorized here. They can seed a separate read-history integration after independent finalized receipt/program/claim/balance verification, but they cannot be labeled independently paid from this work. Treat A1 as excluded from pending-action examples and do not re-finalize, re-settle, mint or propose extra funding. Old accepted proof JSON is preserved unchanged. Owner history does not prove the app-live execution/publisher connection exists.

## Exact next integration handoff

Origin must first accept the separate action candidate and supply its typed decoder/account/result interfaces and immutable candidate fingerprint. Only then may this work consume that candidate; no candidate was built/imported here. Backend owners then need one actually eligible target account and exact canonical batch/state/fence evidence, including which existing runtime API handles it and where it stops. A fresh independent observer, semantic policy, finite-run reservation and explicit concrete authority-use approval must be reviewed before any key access/release path is implemented. Each missing item currently produces unavailable; no broader HSM or speculative service campaign is required to state this gap.
