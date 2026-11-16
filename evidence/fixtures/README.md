# Synthetic fixtures only

`request.json` and `context.json` are one generated fixture snapshot. The Ed25519 private key existed only in the producing process and was discarded. Account/trader/genesis/blockhash/fencing facts are synthetic. Historical source program IDs appear solely because the development SDK validates its source profile. This snapshot is useful for read-only parsing and operational-unavailable responses; its short-lived context will expire and cannot authorize a later fixture signature.

Use `npm run fixture -- --data-dir ./fixture-data` for a fresh complete demonstration. Tests generate fresh contexts/keys in memory and remove their isolated temporary stores. Validation results live in `../validation.json`; the local demonstration store is kept separately under `fixture-data/` and is ignored by Git.

There are no actual chain/network observations, wallet operations, deployed integration checks or production authority in this directory.
