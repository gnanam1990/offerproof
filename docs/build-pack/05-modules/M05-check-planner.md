# M05: Graph 2 (check planner) and plan policy

Status: SPECIFICATION_ONLY.
Depends on: M03, M04.

## Goal
For a list of claims and a cap, the system produces an approved plan that never exceeds the cap and only uses registry services.

## Work
- `graphs/check-planner/`: prompt with AGENT and DECISION steps, schemas, samples; [HUMAN] create in console
- `packages/core/plan-policy.ts`: pure function (claims, proposal, registry, cap) → approved steps and skipped claims with reasons
- Default plan table used when the graph is unavailable
- `POST /v1/cases/:id/approve-plan`

## Tests to write first
- T-013 (see `03-TEST-PLAN.md`)
- T-014 (see `03-TEST-PLAN.md`)
- T-015 (see `03-TEST-PLAN.md`)

## Definition of Done
- [ ] Property test passes
- [ ] A plan for the sample offer is shown with per-step prices
- [ ] `pnpm lint && pnpm typecheck && pnpm test` pass locally
- [ ] `DECISIONS.md` and `PROVEN.md` updated

## Ship it
Branch `m05-check-planner` → small real commits from the owner's account → PR with commands and results → checks green (or CI_BLOCKED with a clean-clone run pasted) → self-review the diff against this list → `gh pr merge --merge --delete-branch` → next module.
