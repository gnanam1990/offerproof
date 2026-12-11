# Offerproof: technical design

## Architecture

```mermaid
flowchart LR
  U[User or agent] --> WEB[Web app]
  U --> API[API - Fastify]
  WEB --> API
  API --> INTAKE[Intake and redaction]
  INTAKE --> G1[[SERV graph 1: claim extractor]]
  G1 --> CLAIMS[(Claims)]
  CLAIMS --> G2[[SERV graph 2: check planner]]
  G2 --> POLICY[Plan policy - deterministic]
  POLICY --> BROKER[Kite broker - kpass]
  BROKER --> SRC[Paid sources in the Kite catalog]
  SRC --> EVID[(Evidence and receipts)]
  EVID --> RULES[Verdict rules - deterministic]
  RULES --> G3[[SERV graph 3: verdict writer]]
  G3 --> REPORT[Report and proof card]
  REPORT --> U
  CLAIMS --> G4[[SERV graph 4: reference call script]]
  G4 --> BROKER
```

Rule of the design: graphs propose, code decides. A graph can suggest claims, suggest lookups and write explanations. Code validates the suggestion against a schema, applies policy, pays, and computes the verdict.

## Repo tree
```
apps/api            Fastify API, routes, auth, x402 seller endpoint
apps/web            React + Vite UI
apps/broker         the only process that runs kpass; local HTTP on a unix socket
packages/core       types, state machines, verdict rules, plan policy (pure)
packages/db         SQL migrations, repositories (node:sqlite)
packages/serv       SERV graph client, schemas, cache
packages/sources    one adapter per paid source, request builders, response parsers
packages/intake     document parsing, redaction
packages/card       proof card signing and verification
packages/eval       labelled sample set and scoring
graphs/             prompt text, input schema, output schema, sample runs per graph
docs/               build pack, ADRs
```

## Data model (SQLite)
- `cases(id, kind OFFER|CANDIDATE, owner_id, state, cap_cents, spent_cents, created_at, deleted_at)`
- `consents(id, case_id, subject, scope_json, text_version, accepted_at, revoked_at)`
- `claims(id, case_id, type, subject_json, text_span, state, verdict, verdict_rule, verdict_at)`
- `plans(id, case_id, graph_request_id, proposed_json, approved_json, est_cents)`
- `lookups(id, claim_id, service_id, request_digest, state, price_cents, started_at, finished_at)`
- `ledger(id, case_id, lookup_id, kind RESERVE|CAPTURE|RELEASE, cents, idempotency_key, session_id, payment_source, receipt_digest, at)`
- `evidence(id, lookup_id, source_name, fetched_at, fields_json, raw_digest)`
- `graph_runs(id, graph_id, input_digest, request_id, output_json, valid, latency_ms, at)`
- `cards(id, case_id, payload_json, signature, key_id, issued_at, expires_at, revoked_at)`
- `referees(id, case_id, contact_enc, consent_id, state)`
Raw documents are stored encrypted with a per-case key and deleted after extraction unless the owner keeps them. Deleting a case deletes the key.

## Claim types (v1)
`COMPANY_EXISTS`, `COMPANY_NUMBER_MATCHES_NAME`, `COMPANY_ACTIVE`, `COMPANY_ADDRESS_MATCHES`, `SENDER_DOMAIN_BELONGS_TO_COMPANY`, `SENDER_DOMAIN_AGE`, `SENDER_EMAIL_DELIVERABLE`, `COMPANY_NOT_SANCTIONED`, `COMPANY_HAS_PUBLIC_PRESENCE`, `RECRUITER_ACCOUNT_EXISTS`, `OFFER_ASKS_FOR_PAYMENT` (rule only, no lookup), `EMPLOYER_EXISTED_IN_PERIOD`, `CONTRIBUTED_TO_REPO`, `CONTROLS_GITHUB_ACCOUNT`, `REFEREE_CONFIRMS_PERIOD`.

## State machines
- Case: `DRAFT → EXTRACTED → PLANNED → AWAITING_APPROVAL → RUNNING → DONE`, with `FAILED` and `DELETED`.
- Lookup: `PLANNED → RESERVED → SENT → OK | SOURCE_ERROR | UNKNOWN`, plus `SKIPPED` for a lookup never sent. UNKNOWN keeps its reservation until reconciled by idempotency key.
- Claim: `EXTRACTED → CHECKING → SUPPORTED | CONTRADICTED | UNVERIFIABLE | NOT_CHECKED`, plus `REMOVED` when the owner drops a claim before checking.
Transitions are a pure function `next(state, event)` with a table test covering every pair.

## Money invariants
- INV-1: `sum(RESERVE) - sum(RELEASE) <= cap_cents` for every case, at every commit.
- INV-2: one RESERVE per lookup; one send per RESERVE; idempotency key is `case_id:lookup_id`.
- INV-3: CAPTURE cents come from the provider's receipt, never from the plan estimate. If receipt > reserve, the case stops and is flagged.
- INV-4: a lookup whose payment source is not the expected session stops the case.
- INV-5: the model never supplies a price, a URL or a service id that is used unchecked. Service ids must exist in the pinned registry.

## SERV graph call graph
Each graph has `graphs/<name>/prompt.txt`, `input.schema.json`, `output.schema.json`, `samples/`.

| Graph | Steps | Input | Output (schema-checked) | Code after it |
|---|---|---|---|---|
| G1 claim extractor | AGENT (read the text) → SCRIPT (emit claims) | redacted document text, kind | `claims[]: {type, subject, text_span}` with `type` from the fixed list | Drop claims with unknown type or with a span not found in the text |
| G2 check planner | AGENT → DECISION (which source per claim, or none) | claims, registry summary (service names, countries, prices), cap | `steps[]: {claim_id, service_key, reason}` | Policy keeps only registry services valid for the claim type and country, orders by price, cuts at the cap |
| G3 verdict writer | SCRIPT | claim, verdict, evidence fields | `explanation` (plain text, max 300 chars) | Reject if it states a verdict word different from the computed one |
| G4 reference script | AGENT → DECISION (call or email) → SCRIPT | referee relation, claim period, language | `opening`, `questions[]` from a fixed question set, `channel` | Code inserts the mandatory disclosure text itself; the graph cannot remove it |

Graph outputs are cached by SHA-256 of the canonical input. A failed schema check is retried once, then the step falls back: G1 fallback is an error to the user, G2 fallback is the default plan table, G3 fallback is a template sentence, G4 fallback is the fixed script.

## Sequence: offer check
```mermaid
sequenceDiagram
  participant U as User
  participant A as API
  participant S as SERV
  participant B as Broker (kpass)
  participant P as Paid source
  U->>A: POST /cases (offer text, cap)
  A->>S: G1 claims
  A->>S: G2 plan
  A->>U: plan with estimated cost
  U->>A: approve
  A->>B: ensure session (cap)
  Note over B: [HUMAN] passkey approval if a new session is needed
  loop each planned lookup
    A->>A: RESERVE in ledger
    A->>B: execute(url, idempotency key)
    B->>P: paid call
    P-->>B: data + receipt
    B-->>A: result, payment source, receipt
    A->>A: CAPTURE, store evidence, run verdict rule
  end
  A->>S: G3 explanation per claim
  A-->>U: report
```

## API (v1)
- `POST /v1/cases` `{kind, text | file, cap_cents}` → case with claims
- `GET /v1/cases/:id` → state, claims, plan, ledger summary
- `POST /v1/cases/:id/consent` `{scope, text_version}`
- `POST /v1/cases/:id/approve-plan`
- `GET /v1/cases/:id/report`
- `DELETE /v1/cases/:id`
- `POST /v1/cases/:id/card` → card; `POST /v1/cards/:id/revoke`
- `GET /v1/verify/card/:id` → `{status: VALID|EXPIRED|REVOKED|BAD_SIGNATURE, claims}`
- `POST /v1/check/offer` paid x402 endpoint for agents (M13)
All bodies validated with Zod. Errors use one shape `{code, message}`.

## Broker
A separate small process, the only one allowed to spawn `kpass`. It listens on a unix socket (mode 0600). The API sends `{op, case_id, lookup_id, service_key, params}`; the broker builds the URL and body from the pinned registry (the API cannot pass a raw URL), runs `kpass session execute`, and returns the parsed result with payment source and receipt. An ESLint rule and a test forbid importing `node:child_process` outside `apps/broker`.

## Source adapters
One file per service: `buildRequest(params) → {method, url, headers, body}`, `parse(response) → fields`, `price`, `countries`, `claimTypes`. Each has recorded fixtures (real responses, personal data removed) and a contract test. A service is `enabled` only after one real call is recorded in `PROVEN.md`.

## Verdict rules
Pure functions `rule(claim, evidence[]) → {verdict, ruleId, shown}`. Examples:
- R-NUMBER-NAME: registry record for the number exists and normalized names match → SUPPORTED; exists and names differ → CONTRADICTED; not found → CONTRADICTED; source error → UNVERIFIABLE.
- R-DOMAIN-AGE: creation date under 90 days → CONTRADICTED for "established company domain"; else SUPPORTED. The threshold is a named constant with a test.
- R-PAYMENT-ASK: the offer text asks the candidate for money → flagged, no lookup.
Name normalization (case, punctuation, legal suffixes such as Ltd, GmbH, SARL) is its own tested function.

## Security and threat model
- Prompt injection in uploaded documents: document text goes to G1 as data inside a JSON field; outputs are schema-checked; no graph output is ever used as a URL, service id or amount without registry lookup.
- Spend abuse: per-case cap, per-user daily cap, per-IP rate limit, plan approval before any paid call.
- Stalking and misuse: person-related lookups need a consent record for that subject; control of a GitHub account is proven by a one-time code; reference contacts are added only by the candidate.
- Secrets: see AGENTS.md. A logger scrubs registered secret values.
- Card forgery: Ed25519 signature over the canonical payload; key id in the card; public key published at `/.well-known/offerproof-keys.json`.
- SSRF: the broker only calls hosts in the pinned registry.

## Config
See `08-reference/env.example`. Graph ids, key file paths, caps, the broker socket path, the card signing key path.

## Deployment
One small host (for example Render) running `apps/api` and `apps/broker` with a persistent disk for SQLite and the `kpass` state directory; `apps/web` as static files. Local run with `pnpm dev`. Deployment is [HUMAN] for account and billing steps.
