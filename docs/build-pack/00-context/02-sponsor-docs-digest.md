# Sponsor facts digest

Items marked ⚠ are not verified at the current version and have a spike id.

## SERV (OpenServ) Graphs
- Call: `POST https://inference-api.openserv.ai/v1/responses`
- Headers: `authorization: Bearer <SERV key>`, `content-type: application/json`
- Body: `{"model": "<gr_ id>", "instructions": "<the run input as a JSON string>"}`
- The graph id matches `^gr_[A-Za-z0-9]{6,64}$`.
- Response header `x-openserv-request-id` identifies the run. Store it with every call.
- A graph is built in the SERV console by splitting a system prompt into steps of three kinds: AGENT, DECISION, SCRIPT. Creating and editing graphs is a [HUMAN] console step; the repo stores each graph's prompt text, input schema and output schema under `graphs/`.
- The console also has Simulate, What if, Shadow and Doctor. Use them for testing; do not rebuild them.
- Budget: the builder has about 10 USD of SERV credit. Cache graph outputs by input digest and never call a graph twice for the same input.
- Working reference (the builder's own repo, public, MIT): `gnanam1990/uptimebuyer`, files `graphs/call-graph.mjs` and `packages/evidence/src/reasoning/serv-graph-adapter.ts`.
- ⚠ S3: confirm the response body shape for a new graph and write its Zod schema from a real response.

## Kite Passport CLI (`kpass`)
Seen on this machine 11 Dec 2026: `kpass 6.13.15`. Global flags: `--base-url` (default `https://passport.prod.gokite.ai`), `--output json`, `--no-interactive`.

Commands from `kpass --help`:
- `kpass status`, `kpass health`, `kpass me`
- `kpass allowance status` (free)
- `kpass agent create --uid <slug> [--kind buyer|seller] [--url https://…] [--name …] [--description …] [--visibility listed|unlisted] [--skill …] [--category …] [--price …]`
- `kpass agent init`, `kpass agent bind --agent <ref> [--wait]`, `kpass agent status`
- `kpass agent directory search --query <text> [--kind buyer|seller]`
- `kpass session create` (pay from the account allowance, no approval)
- `kpass session create --delegation <json> --separate [--preview] [--no-browser]` (separate spending session, passkey approval by the owner: [HUMAN])
- `kpass session status --request-id <id> [--wait]`
- `kpass session list [--status active|expired]`, `kpass session use --session-id <id>`
- `kpass session execute --url <url> --idempotency-key <key> [--method POST] [--headers <json>] [--body <json>]`

Known behaviour (from the builder's UptimeBuyer adapter, written against 6.13.2):
- The execute result names its payment `source`. If it says `allowance` when a session was expected, treat the call as outside the cap and stop.
- The account allowance is at most 100 USD and is shared across the account's agents.
- Settlement seen: USDC on Base. Kite Chain is not a Passport chain since 17 Nov 2026. Do not claim Kite L1 settlement.
- Run `kpass` with an argument vector (never a shell string), never pass a value that starts with `-`, set a hard timeout.
- Working reference: `gnanam1990/uptimebuyer`, `apps/kite-broker/src/adapters/kite-passport.ts`.
- ⚠ S1: the 6.13.15 help says session commands moved to the root. Re-run every command with `--output json` and pin the JSON shapes in contract tests.
- ⚠ S2: one real paid call through a separate session, receipt read back.

## Kite paid catalog (`ksearch`)
- `ksearch service search <words>`, `ksearch service get <id>` (full JSON), `ksearch service list`.
- `ksearch` is already installed on the builder machine (`ksearch --help`).
- Services found on 11 Dec 2026 that Offerproof uses are listed with ids in `08-reference/kite-services.md`. Ids and prices can change: M04 builds a drift check.

## Not available in the catalog (searched 11 Dec 2026, zero matches)
- India company registry (MCA, GST).
- US private company registry by state. Only US public company filings and the global LEI registry were found.
Offerproof must say "cannot verify in this country yet" instead of guessing.
