# Decisions

| Date       | Decision                                                                                          | Why                                                                                                   |
| ---------- | ------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| 2026-12-11 | TypeScript, Node 22, pnpm workspaces, Vitest, ESLint, Prettier                                    | Same toolchain as the owner's earlier Kite project, so the Kite and SERV adapters can be carried over |
| 2026-12-11 | SQLite through Drizzle, added in M01                                                              | One file on disk is enough for this product and keeps deployment to one host                          |
| 2026-12-11 | Only `apps/broker` may spawn processes; enforced by an ESLint rule and `tests/boundaries.test.ts` | The Kite Passport CLI and its credentials stay in one process                                         |
| 2026-12-11 | Pull requests are merged with merge commits                                                       | The rewards program counts real commits on `main`                                                     |
| 2026-12-11 | `apps/web` holds no React or Vite dependency yet                                                  | The UI arrives in M09; no dependency before it is used                                                |
