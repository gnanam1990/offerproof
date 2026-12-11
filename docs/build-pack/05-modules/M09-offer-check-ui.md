# M09: Offer Check journey (December release)

Status: SPECIFICATION_ONLY.
Depends on: M05, M08.

## Goal
A job seeker can go from pasted offer to a claim-by-claim report with receipts, in the Kite theme, on desktop and phone.

## Work
- Screens 1 to 6 and 11 from `04-UIUX-SPEC.md` with every state
- Theme tokens as CSS variables and Tailwind theme
- Report page with evidence drawer and spend summary
- Browser review at 1440, 768, 375; screenshots under `evidence/ui/`
- Tag release `v0.1.0`; update README honesty section
- [HUMAN] X post: progress, stack, SERV Graph screenshot, tags `@openservai` and `@GoKiteAI`

## Tests to write first
- T-027 (see `03-TEST-PLAN.md`)
- T-028 (see `03-TEST-PLAN.md`)
- T-029 (see `03-TEST-PLAN.md`)

## Definition of Done
- [ ] Demo acceptance run passes and is recorded
- [ ] Release tagged
- [ ] `pnpm lint && pnpm typecheck && pnpm test` pass locally
- [ ] `DECISIONS.md` and `PROVEN.md` updated

## Ship it
Branch `m09-offer-check-ui` → small real commits from the owner's account → PR with commands and results → checks green (or CI_BLOCKED with a clean-clone run pasted) → self-review the diff against this list → `gh pr merge --merge --delete-branch` → next module.
