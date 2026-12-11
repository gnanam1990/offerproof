# Risk register

| Risk | Effect | Handling |
|---|---|---|
| Checking a person can be a regulated background check | Legal exposure | Candidate-initiated and candidate-owned only; no employer-ordered checks; no criminal, credit or health data; [HUMAN] legal advice before charging money |
| Personal data in documents | Privacy harm | Redaction before model calls, delete after extraction, per-case key, deletion test T-032 |
| Wrong verdict harms a real company or person | Reputational harm to them | Per-claim verdicts with the source shown; never "scam"; UNVERIFIABLE when unsure; a visible "report a wrong result" link |
| Lookup cost above what users pay | No business | Ledger measures cost per case from the first run; cheapest sufficient source; cap |
| Registry coverage outside Europe is thin | Many UNVERIFIABLE results | Coverage table in the UI; say it plainly; do not ask the official Kite repo for new services |
| Catalog service changes price or disappears | Broken checks or overspend | Pinned registry, drift check T-012, receipt-based capture INV-3 |
| `kpass` contract changed since the reference adapter | Payments fail | Spike S1, contract tests on recorded JSON |
| Payment falls back to the account allowance | Spend outside the cap | INV-4 stop rule |
| Phone calls: cost, consent, recording law | Module blocked | Spike S4, email fallback, calls off by default |
| Prompt injection through documents | Wrong claims, wasted spend | Schema checks, registry-only service keys, plan approval by the user |
| One team, one wallet rule | Second repo earns no second monthly reward | [HUMAN] ask OpenServ which repo to claim with |
| SERV credit runs out | Graph steps stop | Cache by input digest, fallbacks per graph, small sample set for live runs |
