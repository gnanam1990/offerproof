# M11: Reference checks by call or email (February release, part 1)

Status: SPECIFICATION_ONLY.
Depends on: M10, M12.

## Goal
A referee the candidate added can confirm a work period by an automated call or an email link, with disclosure, refusal handling and no stored opinions.

## Work
- Spike S4 first: price per call, caller ID options, recording rules, do-not-call behaviour of both phone providers; write findings in `docs/spikes.md`; choose F1, F2 or F3
- `graphs/reference-script/`: AGENT, DECISION, SCRIPT prompt; fixed question set; [HUMAN] create in console
- Mandatory disclosure inserted by code
- Phone adapter (create call, poll transcript) and email adapter (send, signed reply link)
- Transcript → structured answers; raw transcript deleted after parsing
- Screen 10
- [HUMAN] every live call needs explicit approval and a consenting test referee

## Tests to write first
- T-035 (see `03-TEST-PLAN.md`)
- T-036 (see `03-TEST-PLAN.md`)
- T-037 (see `03-TEST-PLAN.md`)

## Definition of Done
- [ ] Disclosure present in all scripts
- [ ] Refusal path tested
- [ ] One consented live call or the fallback recorded honestly
- [ ] `pnpm lint && pnpm typecheck && pnpm test` pass locally
- [ ] `DECISIONS.md` and `PROVEN.md` updated

## Ship it
Branch `m11-reference-checks` → small real commits from the owner's account → PR with commands and results → checks green (or CI_BLOCKED with a clean-clone run pasted) → self-review the diff against this list → `gh pr merge --merge --delete-branch` → next module.
