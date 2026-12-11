# Modules

| Id | Title | Depends on | Release |
|---|---|---|---|
| M00 | Repo, CI, licence, registration | none | December |
| M01 | Domain types, state machines, database | M00 | December |
| M02 | Document intake and redaction | M01 | December |
| M03 | SERV client and graph 1 (claim extractor) | M02 | December |
| M04 | Pinned registry of Kite catalog services | M01 | December |
| M05 | Graph 2 (check planner) and plan policy | M03, M04 | December |
| M06 | Kite broker, sessions and the spend ledger | M01, M04 | December |
| M07 | Source adapters for offer checks | M04, M06 | December |
| M08 | Verdict rules and graph 3 (verdict writer) | M07 | December |
| M09 | Offer Check journey (December release) | M05, M08 | December |
| M10 | Candidate Check with consent (January release, part 1) | M09 | January |
| M11 | Reference checks by call or email (February release, part 1) | M10, M12 | February |
| M12 | Proof card and public verification (January release, part 2) | M10 | January |
| M13 | Agent API and Kite seller offering (February release, part 2) | M09, M12 | February |
| M14 | Evaluation set, limits, audit, final release | M11, M13 | February |

Build order: M00, M01, M02, M03, M04, M05, M06, M07, M08, M09, M10, M12, M11, M13, M14.
M04 and M06 can run beside M02 and M03 if two people work at once; they touch different packages.
