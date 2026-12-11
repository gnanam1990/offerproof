# M12: Proof card and public verification (January release, part 2)

Status: SPECIFICATION_ONLY.
Depends on: M10.

## Goal
A candidate owns a signed, expiring, revocable card that anyone can verify without an account.

## Work
- `packages/card`: canonical payload, Ed25519 sign and verify, key id, expiry
- `/.well-known/offerproof-keys.json`
- Card API, revoke, screens 8 and 9, `GET /v1/verify/card/:id`
- Tag release `v0.2.0`; [HUMAN] X post with graph screenshot

## Tests to write first
- T-033 (see `03-TEST-PLAN.md`)
- T-034 (see `03-TEST-PLAN.md`)

## Definition of Done
- [ ] Tamper test fails verification
- [ ] Card holds no raw text or contact details
- [ ] `pnpm lint && pnpm typecheck && pnpm test` pass locally
- [ ] `DECISIONS.md` and `PROVEN.md` updated

## Ship it
Branch `m12-proof-card` → small real commits from the owner's account → PR with commands and results → checks green (or CI_BLOCKED with a clean-clone run pasted) → self-review the diff against this list → `gh pr merge --merge --delete-branch` → next module.
