# P30 deployment and authority boundary: backend integration contract

This is an assessment and integration handoff, not an activated signer profile or a new backend API. The implemented signer remains `setl8-sign-m1-v1`; normal `decide` returns `unavailable`, `signature:null`, and no submission/finality capability. All existing M1/M2 implementation and evidence remain unchanged.

## Authority classes must stay separate

| Purpose | Signing authority | Signer service responsibility |
| --- | --- | --- |
| App purchase / `open_account` | **Trader wallet**, signing its exact Solana transaction | None; do not route it to the evaluator signer |
| Off-chain trading intent | Trader signature over the SDK's exact account/nonce/order signing message | None; this is a different encoding and authorization from a purchase |
| `post_journal` / `report_fail` | Future explicitly approved evaluator authority and exact inspected compiled message | Current service only records unavailable operational decisions; disposable fixture mode is separate |
| Admin, upgrade, keeper, pass/finalization or settlement action | Its independently defined authority | Outside this journal signer's allowlist; no role inheritance from a public admin address |

A public evaluator/admin/upgrade address, an owned-account receipt, a wallet session or a backend `approved` flag is not a signing capability. This work deliberately does not import the public handoff's evaluator object, follow any key path, or inspect any key file.

## Three distinct compatibility boundaries

1. **Accepted historical local fixture context:** SDK `0.1.0-dev.4`, wire interface `setl8-sdk-dev-v1`, runtime `2c70883ac805f02844530cab5989a98f769ef73e`. The SDK's DevelopmentConfig requires its source lev/vault IDs and `localnet`; its genesis bytes are synthetic caller-supplied data. M1/M2 prove local codec, parser, policy, durability and cross-language signature behavior only.
2. **P30 purchase/account-read proposal:** proposed SDK `0.1.0-dev.5` and profile `p30-devnet-2026-10-31-v1`, retaining the wire interface where reviewed. Origin selected a throwaway devnet environment for isolated app work. The SDK proposal is limited to unsigned purchases, checked account reads and purchase-receipt correlation. It excludes journal posting, evaluator lifecycle/admin actions, delayed finalization, payout/settlement and production authority. This signer does not import that candidate or promote it to an accepted dependency.
3. **Future journal signing:** requires a separately reviewed compatible deployment/runtime/SDK/policy and independent current evidence. Neither the purchase candidate nor an owner-demonstrated journal transaction substitutes for that acceptance. Deferred runtime APIs and the combined runtime/SDK handoff remain pending; do not create a private lifecycle/configuration/sequence workaround here.

The source-only constructor still refuses the actual P30 IDs/cluster. Existing structural binding availability is not permission to sign every bound instruction.

## Public tuple reviewed as a reference

The owner JSON's SHA-256 is `ccce15b4f0d25b5e6a93c43813f0d553cae4c02ea6cd702de54c3ea5aa4ecf54`, matching the proposal/Origin checkpoint at inspection. A strictly selected public projection is saved in `public-reference.json`. It is not a complete manifest import or a signer deployment attestation.

| Field | Owner-declared P30 value |
| --- | --- |
| Cluster / genesis | devnet / `EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG` |
| Lev program | `HmkvQfgCMnihGzdZE1FTKVacZN76JS9bfEu2QBJBAdvY` |
| Lev image | 862,704 bytes; SHA-256 `03b0333240a531af718f297d803d512efaf2cb5cd1edf21712e0734e179343ee` |
| Vault program | `qmeDsSeK7eFSU8aNoqLFJxZstoMA3EgMrcsuMFjsF2Z` |
| Vault image | 535,712 bytes; SHA-256 `ef6bbe719c466006795c43eb1cf708a9e1fec42c92b4e29e7c66a9bf61a0f15c` |
| Lev config / ruleset | `BySmg4NH3BJfBgZcPFSGJP3acRmqySGE2LvNk8GUF8xn` / `NFByy5LbVEvHCuEcuC1WVpZ5ModpNQb4nEXYdNhBTmj` |
| Vault state / registry | `G7qpP8L2kXGP7VYuvhioEQLEuWxUngxDmxqxEqnpUCbT` / `FUVukP8gz8kpxXXt3UbE4C3UCAcp31gRMqEacQvUP9pv` |
| Vault public admin pair (SL8 / ROV) | `HiB78C1x7TMsHzkAzvxwaVGvkFCPFdxy4WzcV2NmE9i2` / `2hdsCzasnWDo96STaZYNWaFUoHWt5qLQGrMTwGqU5HtH` |
| Lookup table | `null`; the handoff does not supply a journal lookup snapshot |

These deployed IDs, images and custom-admin vault identity differ from the accepted source-only context. The SDK proposal reports reused historical finalized observations and offline PDA checks; this signer made **no new RPC request or chain observation**. That prior evidence is not fresh journal sequence/ownership/blockhash/lookup evidence. The public JSON and its hashes cannot authenticate current mutable state or prevent a later upgrade. The proposal also discloses incomplete full lev build/source/features/re-key/IDL provenance and unresolved compute/mock-proof findings. This assessment does not resolve those issues.

## Narrow backend handoff now

The purchase composition path should persist public purchase-attempt context before a wallet prompt/send, correlate the wallet's exact transaction/receipt and reconcile uncertain outcomes without duplicate payment. It remains the backend/frontend/trader-wallet workstream. A purchase acknowledgement or checked `Opened` event can inform an owned-account view; it must not automatically request an evaluator signature or apply a deferred runtime transition.

For journal work, keep the existing `publisher::SignRequest` mapping and M1 JSON shape unchanged: account, immutable work ID, prepared attempt ID, holder, lease epoch, exact compiled message bytes/hash and validity height; the existing envelope adds version and a backend namespace. Do not add `purchase`, `admin_approved`, `deployment_verified`, raw owner manifests or `trusted_context` flags to bypass the schema. Unknown fields are refused. Public deployment information belongs in separately reviewed application configuration/evidence, not in a backend claim that the signer trusts.

Current readiness response:

```json
{
  "assessment": "P30 purchase/read scope does not authorize journal signing",
  "purchase_signer": "trader_wallet",
  "journal_signer_status": "unavailable",
  "signature": null,
  "profile_enabled": false,
  "submission": "unavailable",
  "finality": "unavailable"
}
```

This block describes readiness; it is not an implemented endpoint or a replacement for `OperationalResponseV1`. Actual responses and refusal codes remain those in `../contracts/backend-v1.d.ts` and the unchanged signer implementation.

## Exact gates before a future journal-signing integration

All gates below require a separate reviewed integration. None is enabled by this milestone.

1. **Purpose-scoped release acceptance.** Accept one identified runtime/SDK/deployment/policy tuple for journal posting and failure reporting, including exact source/build/features/re-key/binary/IDL provenance and disposition of applicable journal/proof/CU findings. The purchase/account-read profile cannot be reused as a blanket journal release. Keep pending canonical lifecycle, configuration-history and sequence semantics unavailable until their owner supplies the agreed API/export.
2. **Authenticated backend/environment identity.** Bind a service principal and stable namespace to an independently configured cluster/genesis/deployment profile. The request body cannot choose its own authority. Prevent cross-cluster/profile request-identity collisions through a reviewed isolated store/namespace strategy; existing M1 identity includes backend namespace/account/work/attempt, while request/context/policy digests bind the exact contents. Never reinterpret an old attempt under another environment.
3. **Fresh independently trusted account and configuration evidence.** Establish current deployed program image/upgrade state, account owner/PDA, immutable trader/challenge/ruleset origin, current authorized evaluator and applicable config identity from an approved evidence source. Preserve raw provenance, commitment/slot/time and freshness/partition rules. The public manifest, old observation or backend claim alone cannot establish these facts. The signer does not read keys to establish a public authority relation.
4. **Fresh journal state and exact canonical work.** Independently establish the current journal sequence/previous hash and lifecycle eligibility; authenticate the canonical job's exact payload, ending sequence/hash, kind/reason, market set, CU and transaction format. Match the immutable prepared attempt and inspected bytes. Do not derive authoritative sequence from a purchase receipt, a fixture or evaluator-state JSON alone.
5. **Blockhash, fee and lookup evidence.** Require a current blockhash/validity-height observation and approved fee budget/base-fee evidence. For v0, require every actual lookup table's authenticated raw data/owner, activation/maturity and exact resolution. A null handoff lookup table is not permission to use unresolved indices, fetch arbitrary backend-supplied tables, or choose a different transaction format than canonical work specifies. Never reuse a signature after changing message bytes.
6. **Current fencing and durable reconciliation.** Independently verify the live holder/epoch and exact prepared account/work/attempt, with a reviewed reservation protocol covering signature creation/release and ownership transfer. Reconcile earlier produced or uncertain signatures against current chain sequence/hash/validity before replacement. An expired lease, timeout or local absence of a receipt neither revokes a signature nor proves non-submission. Existing local fixture reservations are conservative tests, not a real distributed lease authority.
7. **Reviewed custody and release policy.** Separately choose authenticated process access, authority custody/unlock/rotation/recovery, dead-man behavior, audit anchoring/retention and incident handling. Public throwaway admin/evaluator identities, SDK constructors, CLI arguments or fixture 60-second windows cannot choose or unlock operational custody.
8. **Original-message transport and finalized reconciliation.** Define a durable receipt containing signer identity, exact message hash and signature, verify it against the inspected bytes, and submit those same bytes under separately authorized transport. Record submission attempts and unknown outcomes separately from authenticated finalized effects linked to the exact work/intent. No exactly-once transport claim, automatic finality flag or live service activation is introduced here.

## Focused regression findings

`node p30/check.mjs` exercises the existing parser/policy/store/signature guard without changing them. The SDK-generated unsigned source purchase has the generated **trader** as its required signer; its message and full unsigned packet cannot gain evaluator signing. A synthetic purchase retargeted to the P30 ID is a rejection fixture, not a certified P30 transaction. Using the evaluator's public key as a purchase payer still does not allow the purchase instruction.

Source admin instructions, public admin identities, extra admin approval claims, the actual P30 program ID, arbitrary program IDs, proposed profile/version strings, incomplete identity/sequence context and stale observations remain refused or operationally unavailable. Every attempted negative fixture-signing call stops before `SIGNING_STARTED`; zero fixture and operational signatures are created.

One intentional boundary is recorded explicitly: supplying devnet genesis bytes while keeping a synthetic `localnet` label can still pass the existing *fixture-only* inspection, because its genesis is synthetic caller data. That is not chain identity proof. The same request remains operationally unavailable with `authority:none` and `signature:null`. No policy change was made to conceal this distinction or to turn fixture context into live authority.
