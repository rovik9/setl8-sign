# Local operations and recovery

## Storage and process controls

All storage commands require an explicit `--data-dir` pointing to a private subdirectory of this repository. `init` creates the directory as 0700 and database as 0600 under a 0077 CLI umask. The process checks owner, permissions, symlinks/hardlinks, database identity/mode and sidecar policy. A symlinked ancestor cannot redirect directory creation outside the signer. These checks assume a trusted local operating system/account; they are not isolation against a hostile same-user process or filesystem race.

Use a local filesystem with reliable SQLite locking, fsync and atomic writes. `synchronous=FULL`, rollback `journal_mode=DELETE`, `fullfsync=ON`, explicit transaction commits and a 250 ms busy timeout provide a small synchronous persistence boundary. There is no automatic retry loop or response implying a failed write rolled back. Filesystem or dependency exceptions produce a bounded `STORAGE_OR_DEPENDENCY_UNAVAILABLE` error with `durable_outcome:unknown-until-inspected`.

`get`, `list`, `audit`, `status`, `verify` use SQLite's read-only mode plus `query_only`. They do not initialize stores, recover pending state or change a database. Page results are keyset ordered. `list` uses an exclusive identity cursor; `audit` uses an exclusive integer sequence cursor; limit is 1..100. `get IDENTITY` omits request/context bodies and all fixture signatures; those full inputs remain durably stored for local evidence review.

```sh
node src/cli.mjs list --data-dir ./data --limit 25
node src/cli.mjs audit --data-dir ./data --after 0 --limit 25
node src/cli.mjs verify --data-dir ./data
node src/cli.mjs recover --data-dir ./data
node src/cli.mjs shutdown --data-dir ./data
node src/cli.mjs status --data-dir ./data
node src/cli.mjs resume --data-dir ./data
```

For fixture stores, add `--fixture`. `decide` is operational-only. Fixture signing is available only through `fixture-demo`, which owns generated disposable keys and synthetic contexts. There is no imported-key argument or key file setting.

`shutdown` transactionally stops admission and records an audit event. New decisions and fixture signature releases then fail. It acknowledges local admission stopped after commit; it cannot revoke signatures or stop an external transport. `resume` explicitly reopens local admission. The CLI has no persistent listener to stop. SIGINT/SIGTERM terminate the current foreground command with an unknown-outcome diagnostic; retry first inspects/reconciles durable state. They do not acknowledge a durable admission stop.

## Bounds

| Resource | Bound/behavior |
| --- | --- |
| Request/JSON input | 65,536 bytes; canonical request schema; UTF-8 strict; 16 nesting levels; 4,096 JSON values |
| Stdin | Absolute 2,000 ms deadline, including slow trickle input |
| File input | Regular file, final symlink disallowed, at most bound + one byte read; no FIFO/device input |
| Compiled message/packet | Message ≤1,232 bytes; message + signature prefix + required 64-byte signatures ≤1,232 bytes |
| Accounts/instructions/lookups | ≤64 total accounts; ≤8 parsed instructions; ≤4 lookups; policy permits exactly 2 or 3 instructions |
| Canonical batch | SDK enforces 1..8 events, ≤3 proofs and ≤512-byte signed update per proof; exact payload must fit message |
| Compute | Exact trusted job limit, 1..1,400,000 |
| Fixture evidence age | Observation ≤ current time < expiry; interval ≤60 seconds; lease expiry cannot outlive evidence expiry |
| Durable rows | ≤10,000 decisions, ≤50,000 audit events; ≤16 distinct conflict audit entries per identity |
| SQLite file | ≤16,384 × 4,096-byte pages = 64 MiB; journal can temporarily add roughly another database-sized file |
| Reads | ≤100 rows/page; whole-store verification bounded by file/row limits |
| Contention | 250 ms busy timeout; no unbounded retries |

Audit/decision capacity and storage-full errors deny new writes; immutable identities are never automatically pruned. Recovery itself requires durable space. If a signing-start event cannot receive its recovery event, it stays visibly uncertain; status/verification must not imply recovery completed. Retention, independent backups, quotas and archival identity preservation need a reviewed operational plan before long-term use. Operational evidence/output and graph artifacts outside the DB require their own disk allowance; the database bound is not a whole-host quota.

## Audit integrity and external anchors

Each event hashes a domain-separated canonical object containing sequence, kind, identity, payload/timestamp and the previous event hash. The decision/signature row hash is committed in its corresponding event. Verification checks SQLite integrity, bounds, contiguous hash links, request/context/policy/message bindings, state-machine transitions, audit coverage and every stored fixture signature against the exact original message and evaluator public key. Writes verify the existing prefix under the writer transaction before extending it.

Keep an audit tip independently if you need detection of a consistently truncated suffix:

```sh
node src/cli.mjs verify --data-dir ./data --anchor EXACT_PREVIOUSLY_RETAINED_TIP
```

`--anchor` checks equality with the current tip. It is a fixed-prefix comparison, not a proof that a later tip descends from an arbitrary earlier anchor; save sequence/tip together and compare at a quiescent boundary. Internal hashes do not authenticate acquisition and cannot detect an attacker who rewrites the full database plus every unanchored hash. No remote audit sink, rollback-resistant counter or external anchor service is implemented.

## Restart inspection

`status` and `get` reveal the last durable state. Run `recover` to conservatively mark `SIGNING_STARTED` without a committed signature as `RECOVERY_REQUIRED`. Operational `decide` and fixture demo invoke recovery before admitting work. Recovery is idempotent. A signature start is never automatically retried, even if no committed signature exists. A committed fixture signature remains available only via explicitly authorized fixture APIs, with full context freshness checks. The CLI intentionally has no general signature-export command.

An approval committed before a crash cannot be resumed using a newly generated fixture private key; `DISPOSABLE_KEY_UNAVAILABLE` makes that boundary explicit. Production key custody/recovery has not been implemented. Do not delete a database to clear uncertainty about a real attempt in any later integration.
