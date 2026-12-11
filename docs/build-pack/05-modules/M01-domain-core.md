# M01: Domain types, state machines, database

Status: SPECIFICATION_ONLY.
Depends on: M00.

## Goal
The data model and the three state machines exist as pure code with full table tests.

## Work
- `packages/core`: types for Case, Claim, Plan, Lookup, Evidence, Verdict, Consent; the fixed claim-type list
- `next(state, event)` for case, lookup and claim
- `packages/db`: Drizzle schema and migrations for every table in the design; repositories with no business logic
- Database constraint: a lookup row for a person-related claim type cannot be inserted without a live consent row

## Tests to write first
- T-001 (see `03-TEST-PLAN.md`)
- T-002 (see `03-TEST-PLAN.md`)

## Definition of Done
- [ ] Every state x event pair is covered
- [ ] Migrations run twice without change
- [ ] `pnpm lint && pnpm typecheck && pnpm test` pass locally
- [ ] `DECISIONS.md` and `PROVEN.md` updated

## Ship it
Branch `m01-domain-core` → small real commits from the owner's account → PR with commands and results → checks green (or CI_BLOCKED with a clean-clone run pasted) → self-review the diff against this list → `gh pr merge --merge --delete-branch` → next module.
