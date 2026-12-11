# M00: Repo, CI, licence, registration

Status: SPECIFICATION_ONLY.
Depends on: none.

## Goal
A public MIT repo with a green pipeline, the pack inside it, and the Electric Capital registration opened.

## Work
- pnpm workspace with the tree from `02-TDD.md`; strict tsconfig, ESLint, Prettier, Vitest wired with one trivial passing test per package
- GitHub Actions workflow: lint, typecheck, test on pull requests and on `main`
- PR template, `DECISIONS.md`, `PROVEN.md`, `.env.example`, MIT `LICENSE`, README with an honesty section (proven / simulated / assumed)
- [HUMAN] `gh repo create <owner>/offerproof --public`; default branch named `main`; branch protection on `main`
- [HUMAN] fork `electric-capital/open-dev-data`, add a migration file listing the repo under the KiteAI ecosystem, open the pull request; note its URL in `PROVEN.md`
- [HUMAN] ask the OpenServ contact whether one team may claim with two repos
- Spike notes file `docs/spikes.md` with S1 to S5 as open items

## Tests to write first
- CI runs and is green on the first PR (or CI_BLOCKED recorded with a clean-clone run)

## Definition of Done
- [ ] Repo is public with MIT licence
- [ ] `main` is protected
- [ ] Registration PR link recorded
- [ ] `pnpm lint && pnpm typecheck && pnpm test` pass
- [ ] `pnpm lint && pnpm typecheck && pnpm test` pass locally
- [ ] `DECISIONS.md` and `PROVEN.md` updated

## Ship it
Branch `m00-repo-bootstrap` → small real commits from the owner's account → PR with commands and results → checks green (or CI_BLOCKED with a clean-clone run pasted) → self-review the diff against this list → `gh pr merge --merge --delete-branch` → next module.
