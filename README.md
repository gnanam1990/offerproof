# Offerproof

Offerproof checks a job offer or a resume one claim at a time. It splits the document into single checkable claims, buys the proof for each claim from a paid data source through Kite Passport, and returns one verdict per claim with the receipt behind it. SERV Graphs do the reasoning steps; code decides every verdict and every payment.

Built for the Kite x SERV Builder Rewards (December 2026 to February 2027).

## Status

The data model, the state machines, the database rules and document intake (parsing, redaction, sealed storage, `POST /v1/cases`) exist and are tested. So does the SERV Graph client with its cache and the claim extractor's filter, tested against a fake transport: the claim extractor graph itself is not created in the SERV console yet, so no real graph has run. There is no server entry point or sign-in yet, so nothing a user can run.

|                      |                                                                                                                                                                                                                              |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Proven by a real run | Nothing yet. See [PROVEN.md](PROVEN.md)                                                                                                                                                                                      |
| Simulated            | SERV Graph answers in tests (a fake transport stands in for the graph)                                                                                                                                                       |
| Assumed              | The design in [docs/build-pack](docs/build-pack/README.md): four SERV Graphs, Kite Passport sessions with a per-case spend cap, the paid sources listed in [kite-services.md](docs/build-pack/08-reference/kite-services.md) |
| Open questions       | [docs/spikes.md](docs/spikes.md)                                                                                                                                                                                             |

## Layout

```
apps/api        HTTP API
apps/web        web app
apps/broker     the only process that runs the Kite Passport CLI
packages/core   types, state machines, verdict rules, plan policy
packages/db     schema, migrations, repositories
packages/serv   SERV Graph client
packages/sources  adapters for paid sources
packages/intake document parsing and redaction
packages/card   proof card signing and verification
packages/eval   labelled sample set and scoring
docs/build-pack the specification this repo is built from
```

## Run the checks

Needs Node 22 and pnpm 11.

```bash
pnpm install --frozen-lockfile
```

```bash
pnpm verify
```

## Licence

MIT. See [LICENSE](LICENSE).
