# Setl8 isolated signer — milestone 1

Runnable local inspection, policy, durable decisions and disposable signing checks. Operational requests always return `unavailable` and `signature: null`. The historical SDK/runtime are development evidence; a reviewed release, trusted chain/fence adapters, service authentication and production custody are still required.

## Run

Use Node **22.23.2** and npm **10.9.8** on macOS/Linux. The signer has no npm runtime dependencies. Its fixture SDK adapter reads the existing sibling `../setl8-sdk/packages/typescript/dist` and checks the recorded historical evidence. This repository does not build, export, repin or install into the SDK. A missing or changed SDK disables source decoding/fixture checks; operational signing stays unavailable.

```sh
cd /Users/rovik/Documents/setl8-sign
npm ci --ignore-scripts --offline
npm run check
node src/cli.mjs help
node src/cli.mjs init --data-dir ./data
node src/cli.mjs inspect ./evidence/fixtures/request.json
node src/cli.mjs decide ./evidence/fixtures/request.json --data-dir ./data
node src/cli.mjs list --data-dir ./data --limit 25
node src/cli.mjs status --data-dir ./data
```

`inspect` parses the exact compiled message without a database or signing authority. `decide` persists inspection and explicit missing prerequisites. Both legacy and v0 are supported within the pinned publisher contract; other message versions are refused. Backend-provided parsed fields or trusted-context claims are rejected by the request schema.

## Disposable fixture demonstration

```sh
npm run fixture -- --data-dir ./fixture-data
node src/cli.mjs status --data-dir ./fixture-data --fixture
node src/cli.mjs verify --data-dir ./fixture-data --fixture
```

The fixture command generates an Ed25519 key in memory, builds a synthetic journal through the existing SDK, independently inspects the compiled bytes, commits its decision, signs those exact bytes, verifies the signature, and checks byte/context changes, idempotency and identity conflicts. It makes no network calls. Private keys are never serialized. Each run creates a new disposable identity and synthetic account. The private key is discarded at process exit; this is not a secure memory-erasure guarantee.

Default demo output omits the fixture signature. Only `fixture-demo --include-signature` explicitly exports it. Operational and fixture databases have incompatible persisted modes. Normal `get`, `list`, `audit`, `status` and `decide` never export signatures.

## Design choices

Node matches the current TypeScript SDK, and its maintained OpenSSL-backed Ed25519 implementation avoids a second crypto binding. The signer parses the message wire format itself; SDK functions decode canonical journal payloads, derive expected PDAs and describe expected account slots. It compares resolved semantics without recompiling the message being signed. This also avoids assuming that the SDK's Rust and TypeScript compilers order all static accounts identically.

SQLite transactions with `synchronous=FULL`, rollback journals and immutable decision/audit/signature records provide local crash recovery. `BEGIN IMMEDIATE` serializes writers. The pinned Node `node:sqlite` API remains experimental; keeping it pinned is an explicit milestone tradeoff, not production approval. See the [Node 22.23.2 SQLite documentation](https://nodejs.org/download/release/v22.23.2/docs/api/sqlite.html). The parser's supported legacy/v0 layouts follow the [Solana wire-format documentation](https://solana.com/docs/core/transactions/versioned-transactions); newer formats do not expand this signer's accepted contract automatically.

The interface is a one-request foreground CLI with no listener. Data directories must be private subdirectories of this repository. Reads and writes are bounded; storage exhaustion causes a refusal/error without pruning durable identities. See [operations](docs/OPERATIONS.md) for limits and recovery.

## Contracts and evidence

- [Backend request, identity, fencing and reconciliation](docs/INTEGRATION.md), with [TypeScript shapes](contracts/backend-v1.d.ts).
- [Allowlist and trust sources](docs/POLICY.md).
- [Operational controls and recovery](docs/OPERATIONS.md).
- [Milestone report](docs/MILESTONE_1.md) and [concise Origin Chat handoff](docs/ORIGIN_HANDOFF.md).
- [Validation evidence](evidence/validation.json) and [synthetic fixture snapshot](evidence/fixtures/README.md).

Preparation, policy approval, signature creation, submission and chain finality are separate boundaries. A timeout cannot establish absence of a signature or submission; lease expiry cannot revoke a signature. This milestone implements no transaction transport, chain attestation or finality adapter.
