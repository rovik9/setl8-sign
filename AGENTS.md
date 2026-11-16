# Isolated signer

Only this repository is writable for signer work. Backend, SDK, verifier and canonical repositories are read-only references. Do not read operational key files, create production keys, submit transactions, deploy, commit, push, create remotes, re-export or repin canonical dependencies. Signing is restricted to keys generated in memory by fixture tooling. Operational mode must remain unavailable until a separately reviewed integration supplies authority and evidence.

Use `npm run check` for validation. Use `graphify query` before codebase searches when `graphify-out/graph.json` exists. After code changes run `graphify update .`; graph maintenance is AST-only with no semantic API calls.
