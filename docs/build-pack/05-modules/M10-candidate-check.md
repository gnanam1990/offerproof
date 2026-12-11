# M10: Candidate Check with consent (January release, part 1)

Status: SPECIFICATION_ONLY.
Depends on: M09.

## Goal
A candidate can check their own resume. Nothing about a person is looked up without their recorded consent, and they can delete everything.

## Work
- Consent text v1 with per-category scope; consent API and screen 7
- Resume claim types: `EMPLOYER_EXISTED_IN_PERIOD`, `CONTRIBUTED_TO_REPO`, `CONTROLS_GITHUB_ACCOUNT`
- GitHub control proof by one-time code; GitHub adapter (repo and commit data) with fixtures
- Case deletion: documents, claims, evidence fields and case key removed; ledger kept without personal data
- Extend G1 and G2 samples for resumes

## Tests to write first
- T-030 (see `03-TEST-PLAN.md`)
- T-031 (see `03-TEST-PLAN.md`)
- T-032 (see `03-TEST-PLAN.md`)

## Definition of Done
- [ ] Consent constraint proven at the database level
- [ ] Deletion test passes
- [ ] `pnpm lint && pnpm typecheck && pnpm test` pass locally
- [ ] `DECISIONS.md` and `PROVEN.md` updated

## Ship it
Branch `m10-candidate-check` → small real commits from the owner's account → PR with commands and results → checks green (or CI_BLOCKED with a clean-clone run pasted) → self-review the diff against this list → `gh pr merge --merge --delete-branch` → next module.
