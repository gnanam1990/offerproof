# Feasibility and gaps (11 Dec 2026)

## Verified facts
| Fact | Source |
|---|---|
| Program rules, rewards, dates | Rewards page, read in a browser 11 Dec 2026 |
| `kpass` 6.13.15 is installed; command list as in the digest | `kpass --version`, `kpass --help` run locally |
| The catalog sells every lookup type Offerproof needs for UK, Norway, EU, US public companies and LEI | `ksearch service search` run locally, results in `08-reference/kite-services.md` |
| AI phone call endpoints exist (two providers), with call transcript read-back | same search |
| Email send endpoints exist (several providers) | same search |
| SERV graph call format | The builder's working caller `graphs/call-graph.mjs` in UptimeBuyer |
| UptimeBuyer made one real x402 USDC payment through Passport on 13 Nov 2026 | The builder's verification notes |

## Not verified
| Gap | Resolution |
|---|---|
| S1: `kpass` JSON output shapes at 6.13.15 | M06 first task: run each command with `--output json`, save shapes, write contract tests |
| S2: a paid call from this new project through a separate session | M06, [HUMAN] passkey approval, cap 1 USD |
| S3: output shape of a new SERV graph | M03, [HUMAN] creates the graph in the console, agent records one real response |
| S4: phone calls: price per minute, caller ID (one provider sells a number at 20 USD for 30 days), recording disclosure, do-not-call | M11 spike before any code. If cost or rules block it, use F2 |
| S5: listing a seller agent with `kpass agent create --kind seller` without touching the official Kite repo | M13 spike. If it needs an official repo change, cut M13 |
| Catalog service ids and prices marked "untested" in search output | M07: one real call per service at the test cap before it is enabled |
| No India or US private company registry in the catalog | Product says "not verifiable here yet". Do not request new services from the official repo |
| Legal: a report about a candidate made for an employer can be a regulated background check in some countries (for example the US FCRA) | Design choice: the candidate runs the check on themselves and shares the card. The employer never orders a check on a person. This is a design position, not legal advice; [HUMAN] get advice before any commercial launch |

## Fallback ladder for the riskiest dependency (paid lookups through Passport)
- F1: separate Passport session per case with a delegation cap (target design).
- F2: account allowance with the app's own per-case cap in the ledger, session id recorded, stated plainly in the README.
- F3: paid step disabled, recorded real responses replayed through the same adapters, labelled SIMULATED everywhere in UI and README. The SERV graphs still run for real.

## Fallback for reference calls
- F1: AI phone call with consent and disclosure.
- F2: email reference request with a signed reply link.
- F3: reference marked UNVERIFIABLE with the reason shown.
