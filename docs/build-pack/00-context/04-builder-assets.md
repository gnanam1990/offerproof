# Reusable code from the builder's own repos

| Module | Repo and file | What to lift |
|---|---|---|
| M03 SERV adapter | `gnanam1990/uptimebuyer` `packages/evidence/src/reasoning/serv-graph-adapter.ts`, `graphs/call-graph.mjs` | Graph call, request id capture, key read from a 0600 file, schema check at the boundary |
| M06 Kite payments | `gnanam1990/uptimebuyer` `apps/kite-broker/src/adapters/kite-passport.ts` and its tests `t040-*` | `kpass` argument-vector runner, flag-injection guard, decimal USD to cents, session create and execute, "source must not be allowance" check |
| M06 spend ledger | `gnanam1990/uptimebuyer` `docs/adr/0003-kite-broker.md` | Reserve before send, one attempt per intent, UNKNOWN outcome handling. Offerproof needs a much smaller version: one SQLite ledger table |
| M04 catalog drift | `gnanam1990/kitepass-sdk` | Typed wrappers for Passport calls, if still current |
| M13 seller side | `gnanam1990/kiteshop`, `gnanam1990/conduit-kite` | Pay-per-call seller endpoint patterns on Kite |
| M14 evaluation | `gnanam1990/provider-trials` | Frozen sample set, per-sample scoring, cost per accepted result |

Check each file still exists at the repo's current `main` before copying. Copy patterns, not whole apps. All of these are the builder's own code.
