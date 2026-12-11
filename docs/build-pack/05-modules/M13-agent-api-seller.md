# M13: Agent API and Kite seller offering (February release, part 2)

Status: SPECIFICATION_ONLY.
Depends on: M09, M12.

## Goal
Other agents can verify a card for free and buy an offer check per call; Offerproof is on both the buyer and the seller side of Kite.

## Work
- Spike S5 first: can `kpass agent create --kind seller --url https://… --visibility listed` list the offering without any change in the official Kite repo? If not, stop and cut this module's seller part
- `POST /v1/check/offer` as an x402 endpoint: 402 with terms when unpaid, report when paid, idempotent
- OpenAPI document for the agent endpoints
- [HUMAN] seller agent registration and any listing step

## Tests to write first
- T-038 (see `03-TEST-PLAN.md`)

## Definition of Done
- [ ] Unpaid and paid paths tested
- [ ] Spike result recorded
- [ ] `pnpm lint && pnpm typecheck && pnpm test` pass locally
- [ ] `DECISIONS.md` and `PROVEN.md` updated

## Ship it
Branch `m13-agent-api-seller` → small real commits from the owner's account → PR with commands and results → checks green (or CI_BLOCKED with a clean-clone run pasted) → self-review the diff against this list → `gh pr merge --merge --delete-branch` → next module.
