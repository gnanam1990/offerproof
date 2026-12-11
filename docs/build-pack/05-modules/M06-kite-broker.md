# M06: Kite broker, sessions and the spend ledger

Status: SPECIFICATION_ONLY.
Depends on: M01, M04.

## Goal
One isolated process pays for lookups through Kite Passport inside a per-case cap, with a ledger that survives crashes and never pays twice.

## Work
- Spike S1 first: run each `kpass` command with `--output json` at the installed version, save the shapes under `apps/broker/test/fixtures/`, write contract tests
- `apps/broker`: unix-socket server; `kpass` runner with argument vector, flag-injection guard, timeouts; builds requests only from the registry
- Session handling: `kpass session create --delegation <json> --separate --no-browser`, `session status --request-id <id> --wait`, `session execute --url <url> --idempotency-key <key>`
- Ledger: RESERVE before send, CAPTURE from the receipt, RELEASE on definite failure, UNKNOWN reconciliation by idempotency key
- Stop rules for INV-3 and INV-4
- ESLint rule and test: no `node:child_process` outside `apps/broker`
- [HUMAN] Spike S2: approve one session with the passkey, cap 1 USD, run one cheap paid call, read the receipt

## Tests to write first
- T-016 (see `03-TEST-PLAN.md`)
- T-017 (see `03-TEST-PLAN.md`)
- T-018 (see `03-TEST-PLAN.md`)
- T-019 (see `03-TEST-PLAN.md`)
- T-020 (see `03-TEST-PLAN.md`)

## Definition of Done
- [ ] One real paid call recorded in `PROVEN.md` with amount, payment source and receipt digest (no secrets)
- [ ] Crash replay test passes
- [ ] If S2 cannot be done, fallback F2 or F3 is recorded honestly
- [ ] `pnpm lint && pnpm typecheck && pnpm test` pass locally
- [ ] `DECISIONS.md` and `PROVEN.md` updated

## Ship it
Branch `m06-kite-broker` → small real commits from the owner's account → PR with commands and results → checks green (or CI_BLOCKED with a clean-clone run pasted) → self-review the diff against this list → `gh pr merge --merge --delete-branch` → next module.
