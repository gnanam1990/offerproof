# Prompt: M11 Reference checks by call or email (February release, part 1)

Paste this whole message.

You are building Offerproof in this repository. Work only on module M11.

Read first, in this order:
1. `AGENTS.md` in the repo root
2. `docs/build-pack/05-modules/M11-reference-checks.md`
3. The parts of `docs/build-pack/02-TDD.md` and `docs/build-pack/03-TEST-PLAN.md` that this module names
4. `docs/build-pack/00-context/02-sponsor-docs-digest.md` if this module touches SERV or Kite
5. `DECISIONS.md` and `PROVEN.md` for what earlier modules settled

Before coding, confirm that these modules are merged into `main`: M10, M12. If not, stop and say so.

Then:
1. Create the branch `m11-reference-checks`.
2. Write the tests listed in the spec (T-035, T-036, T-037). Run them and show that they fail for the right reason.
3. Implement until they pass. Keep commits small and real, with plain messages. No attribution lines of any kind.
4. Any step marked [HUMAN] in the spec: stop, say exactly what the human must do, and wait.
5. If a spike is listed, do it first and write the finding in `docs/spikes.md` before building on it. If it fails, follow the fallback in `docs/build-pack/00-context/05-feasibility-and-gaps.md` and say so in the README.
6. Run `pnpm lint && pnpm typecheck && pnpm test`.
7. Update `DECISIONS.md` and `PROVEN.md` (command, result, commit).
8. Open the PR with the template, wait for checks, review your own diff against the Definition of Done, merge with a merge commit, delete the branch.

Do not start the next module. Report: what is done, what is proven by a real run, what is simulated, what is blocked and on whom.
