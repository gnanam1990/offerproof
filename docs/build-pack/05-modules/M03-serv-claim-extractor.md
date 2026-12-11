# M03: SERV client and graph 1 (claim extractor)

Status: IMPLEMENTED_LOCAL_PASS (tests only, fake transport). The real graph run is not done: the graph does not exist in the SERV console yet.
Depends on: M02.

## Goal
A real SERV Graph turns document text into typed claims, checked against a schema, cached, with a safe failure path.

## Work
- `packages/serv`: client for `POST https://inference-api.openserv.ai/v1/responses` with `{model: gr_id, instructions: JSON string}`; request id stored; key from a 0600 file
- `graphs/claim-extractor/`: prompt text split into AGENT and SCRIPT steps, input schema, output schema, samples
- [HUMAN] create the graph in the SERV console from the prompt file; put its `gr_` id in config; take a screenshot for the X post
- Spike S3: record one real response, derive the Zod schema from it
- Cache by input digest in `graph_runs`; one retry on schema failure
- Post-filter: unknown claim type or span not in the document → dropped

## Tests to write first
- T-006 (see `03-TEST-PLAN.md`)
- T-007 (see `03-TEST-PLAN.md`)
- T-008 (see `03-TEST-PLAN.md`)
- T-009 (see `03-TEST-PLAN.md`)
- T-010 (see `03-TEST-PLAN.md`)

## Definition of Done
- [ ] One real graph run recorded in `PROVEN.md` with its request id
- [ ] Injection sample produces no verdict-like output
- [ ] Second identical call makes no network request
- [ ] `pnpm verify` pass locally
- [ ] `DECISIONS.md` and `PROVEN.md` updated

## Ship it
Branch `m03-serv-claim-extractor` → small real commits from the owner's account → PR with commands and results → checks green (or CI_BLOCKED with a clean-clone run pasted) → self-review the diff against this list → `gh pr merge --merge --delete-branch` → next module.
