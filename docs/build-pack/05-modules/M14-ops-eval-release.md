# M14: Evaluation set, limits, audit, final release

Status: SPECIFICATION_ONLY.
Depends on: M11, M13.

## Goal
The product can show measured accuracy and cost on a labelled set, holds up under abuse, and ships with honest docs.

## Work
- `packages/eval`: at least 40 labelled documents (synthetic offers and resumes with seeded true and false claims, no real people); scoring script
- Rate limits, per-user daily cap, audit log of every lookup and consent event
- Red-team cases 1 to 7 run and recorded
- README: results table, what is proven, simulated, assumed; architecture diagram; how to run
- Tag release `v1.0.0`; [HUMAN] X post; [HUMAN] monthly claim form

## Tests to write first
- T-039 (see `03-TEST-PLAN.md`)
- T-040 (see `03-TEST-PLAN.md`)

## Definition of Done
- [ ] Evaluation numbers reproducible
- [ ] Red-team results in `PROVEN.md`
- [ ] `pnpm lint && pnpm typecheck && pnpm test` pass locally
- [ ] `DECISIONS.md` and `PROVEN.md` updated

## Ship it
Branch `m14-ops-eval-release` → small real commits from the owner's account → PR with commands and results → checks green (or CI_BLOCKED with a clean-clone run pasted) → self-review the diff against this list → `gh pr merge --merge --delete-branch` → next module.
