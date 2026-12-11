# M04: Pinned registry of Kite catalog services

Status: SPECIFICATION_ONLY.
Depends on: M01.

## Goal
A checked-in registry says exactly which paid services Offerproof may call, for which claim types and countries, at what price; a drift check keeps it honest.

## Work
- `packages/sources/registry.json` from `08-reference/kite-services.md`: service id, host, method, path, price cents, countries, claim types, enabled flag (all false at first)
- Zod schema for the registry
- `pnpm registry:check`: runs `ksearch service get <id>` for each entry and reports price or path changes; a changed or missing service is disabled
- Country coverage table generated from the registry for the UI

## Tests to write first
- T-011 (see `03-TEST-PLAN.md`)
- T-012 (see `03-TEST-PLAN.md`)

## Definition of Done
- [ ] Registry validates
- [ ] Drift check output saved in `PROVEN.md`
- [ ] `pnpm lint && pnpm typecheck && pnpm test` pass locally
- [ ] `DECISIONS.md` and `PROVEN.md` updated

## Ship it
Branch `m04-source-registry` → small real commits from the owner's account → PR with commands and results → checks green (or CI_BLOCKED with a clean-clone run pasted) → self-review the diff against this list → `gh pr merge --merge --delete-branch` → next module.
