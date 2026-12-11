# Proven

Only things that were actually run go here, with the command, the result and the commit.

| Date       | What                                                                                                                                                        | Command       | Result                                                                                                                 | Commit           |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------- | ---------------------------------------------------------------------------------------------------------------------- | ---------------- |
| 2026-12-11 | State machines (every state x event pair), migrations, and the database rules for consent, the cap and the ledger, including bypass attempts with plain SQL | `pnpm verify` | pass, tests only. No SERV Graph call and no Kite payment                                                               | M01 pull request |
| 2026-12-11 | Intake: TXT, PDF and DOCX fixtures give the same text; redaction table; size and type refusals; sealed storage; `POST /v1/cases` through the app in-process | `pnpm verify` | pass, tests only, on made-up fixture letters. No real document, no server started, no SERV Graph call, no Kite payment | M02 pull request |
