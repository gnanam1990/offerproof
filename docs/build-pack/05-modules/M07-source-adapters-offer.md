# M07: Source adapters for offer checks

Status: SPECIFICATION_ONLY.
Depends on: M04, M06.

## Goal
Each paid source needed for offer claims has an adapter with recorded real fixtures and is enabled only after a real call.

## Work
- Adapters: UK/Norway company search, EU company profile, LEI resolve, US public company filings, sanctions name screen, domain age (RDAP), email deliverability, Google places and reviews, X account search
- Each adapter: `buildRequest`, `parse`, error mapping, fixtures with personal data removed
- [HUMAN] approve one live call per adapter at the test cap; flip `enabled` in the registry in the same PR as the fixture

## Tests to write first
- T-021 (see `03-TEST-PLAN.md`)
- T-022 (see `03-TEST-PLAN.md`)

## Definition of Done
- [ ] Every enabled adapter has a real fixture and a `PROVEN.md` line
- [ ] Disabled adapters are listed in the README
- [ ] `pnpm lint && pnpm typecheck && pnpm test` pass locally
- [ ] `DECISIONS.md` and `PROVEN.md` updated

## Ship it
Branch `m07-source-adapters-offer` → small real commits from the owner's account → PR with commands and results → checks green (or CI_BLOCKED with a clean-clone run pasted) → self-review the diff against this list → `gh pr merge --merge --delete-branch` → next module.
