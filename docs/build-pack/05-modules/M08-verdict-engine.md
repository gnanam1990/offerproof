# M08: Verdict rules and graph 3 (verdict writer)

Status: SPECIFICATION_ONLY.
Depends on: M07.

## Goal
Every claim gets a verdict from a pure rule over stored evidence, and a short explanation that cannot contradict it.

## Work
- `packages/core/rules/`: one file per rule with its id, constants and tests
- Name normalization with legal-suffix handling
- `graphs/verdict-writer/`: SCRIPT step prompt, schemas; [HUMAN] create in console
- Guard: explanation naming a different verdict is replaced by the template sentence

## Tests to write first
- T-023 (see `03-TEST-PLAN.md`)
- T-024 (see `03-TEST-PLAN.md`)
- T-025 (see `03-TEST-PLAN.md`)
- T-026 (see `03-TEST-PLAN.md`)

## Definition of Done
- [ ] All rule tables pass
- [ ] No verdict without evidence
- [ ] `pnpm lint && pnpm typecheck && pnpm test` pass locally
- [ ] `DECISIONS.md` and `PROVEN.md` updated

## Ship it
Branch `m08-verdict-engine` → small real commits from the owner's account → PR with commands and results → checks green (or CI_BLOCKED with a clean-clone run pasted) → self-review the diff against this list → `gh pr merge --merge --delete-branch` → next module.
