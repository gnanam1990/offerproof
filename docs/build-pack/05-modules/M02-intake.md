# M02: Document intake and redaction

Status: SPECIFICATION_ONLY.
Depends on: M01.

## Goal
A pasted text or an uploaded PDF, DOCX or TXT becomes normalized text with sensitive numbers removed, stored encrypted per case.

## Work
- `packages/intake`: parsers, size and type limits, normalization (whitespace, unicode)
- Redaction of bank account numbers, card numbers and national id patterns before any text leaves the process
- Per-case encryption key; delete-after-extraction default
- `POST /v1/cases` creates a DRAFT case

## Tests to write first
- T-003 (see `03-TEST-PLAN.md`)
- T-004 (see `03-TEST-PLAN.md`)
- T-005 (see `03-TEST-PLAN.md`)

## Definition of Done
- [ ] Three fixture formats give the same text
- [ ] Redaction table passes
- [ ] Oversize and wrong-type files are refused
- [ ] `pnpm lint && pnpm typecheck && pnpm test` pass locally
- [ ] `DECISIONS.md` and `PROVEN.md` updated

## Ship it
Branch `m02-intake` → small real commits from the owner's account → PR with commands and results → checks green (or CI_BLOCKED with a clean-clone run pasted) → self-review the diff against this list → `gh pr merge --merge --delete-branch` → next module.
