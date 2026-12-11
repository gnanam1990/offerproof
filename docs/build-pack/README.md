# Offerproof build pack: START HERE

Status: SPECIFICATION_ONLY. No product code exists. Nothing here has been run.

## The idea in 30 seconds

Hiring has a trust problem on both sides. Job seekers get fake offers; employers get fake candidates.
Offerproof takes an offer letter or a resume, splits it into single checkable claims, buys the proof for each claim from paid data services through Kite Passport, and returns one verdict per claim with the paid receipt behind it.
SERV Graphs do the reasoning steps. Deterministic code decides every verdict and every payment.

Built for: Kite x SERV Builder Rewards, December 2026 to February 2027 (`00-context/01-hackathon-brief.md`).

## How to use this pack in a new chat

1. Create an empty folder for the product. Unzip this pack into `docs/build-pack/` inside it.
2. Copy `docs/build-pack/AGENTS.md` to the repo root.
3. Paste `docs/build-pack/06-prompts/00-bootstrap.md` as the first message.
4. After M00 is merged, paste one module prompt at a time, in order: `06-prompts/M01-*.md`, then M02, and so on.

## Reading order

1. `00-context/01-hackathon-brief.md`: rules, judging, what counts each month
2. `00-context/05-feasibility-and-gaps.md`: what is verified, what is not, the spikes
3. `01-PRD.md`, then `02-TDD.md`, then `03-TEST-PLAN.md`, then `04-UIUX-SPEC.md`
4. `05-modules/` (spec per module) and `06-prompts/` (prompt per module)
5. `07-demo-and-submission/` and `08-reference/`

## Non-negotiables

- A SERV Graph is in the product path and Kite Passport pays for every lookup. Both are required by the program.
- The model never decides a verdict or a payment. Code does. The model returns schema-checked data only.
- No candidate is checked without their recorded consent. The candidate owns the result.
- Every module is its own branch and pull request. Commits come from the builder's own GitHub account. Bot or agent accounts do not count in this program.
- No AI or tool attribution in commits, PRs, code comments or docs.
- Steps marked [HUMAN] stop the agent: accounts, passkey approval, keys, funding, posting on X, forms.
- The README of the product says what is proven, what is simulated and what is assumed.

## Open spikes (do these first, they are in M00 and M06)

- S1: `kpass` is now 6.13.15 and session commands moved to the root. Re-check the exact command and JSON contract.
- S2: one real paid call end to end through a Passport session, with the receipt read back.
- S3: one real SERV Graph call with a `gr_` id, output checked against the schema.
- S4: AI phone call providers: caller ID cost, recording disclosure, do-not-call handling.
- S5: whether a self-registered Kite seller agent needs anything from the official Kite repo. If it does, M13 is cut.
