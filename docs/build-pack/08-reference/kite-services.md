# Kite catalog services for Offerproof

Found with `ksearch service search` on 11 Dec 2026. Read the full record and current price with `ksearch service get <id>` before pinning. Several were marked "untested" in the catalog. None is enabled until one real call is recorded.

| Use | Claim types | Id | Host and path | Coverage |
|---|---|---|---|---|
| Company search by name | COMPANY_EXISTS, COMPANY_ACTIVE | e9bc64b191303cf3bcbee8e3 | www.celerapi.com GET /v1/company/search | UK, Norway |
| Company by identifier | COMPANY_NUMBER_MATCHES_NAME | 1311960e337e46d9d5cd5964 | x402.tbs-digital.com GET /company/lookup | French SIREN, EU VAT, LEI |
| EU company profiles | COMPANY_EXISTS, COMPANY_ACTIVE, EMPLOYER_EXISTED_IN_PERIOD | api.sirenic.eu (one id per country, for example 0cbff1ed78dad7401785ae0e Ireland, 101aac003acbf6b42ce73ef0 Norway, 73744106c105f9a07e503392 Estonia, df6b75ac5e598c87d40bcde1 Poland) | GET /v1/eu/entreprise/<CC>/:id | per country |
| LEI registry | COMPANY_EXISTS | fc26d29d2a7e11229fcb81e9 | api.oblique.markets POST /api/v1/paid/gleif-resolve | global, only companies with an LEI |
| US public company filings | COMPANY_EXISTS | ee65f1e9697e2ebcd69d6c8c | win.oneshotagent.com POST /v1/tools/lookup/company-filings | US public companies only |
| Sanctions name screen | COMPANY_NOT_SANCTIONED | 8d5776644712175090f351fa | api.sirenic.eu GET /v1/sanctions/check | six official lists |
| Sanctions (second source) | COMPANY_NOT_SANCTIONED | d35c1d561c13760c4354e24f | x402.tbs-digital.com GET /screen/entity | OFAC, UN |
| Court decisions and dockets | optional, company only | b72317cd2e098991906b10b2 | win.oneshotagent.com POST /v1/tools/find/record-court-cases | 0.01 USD seen |
| Domain age | SENDER_DOMAIN_AGE | 36839ad3e7aec5c17c19e80e | x402.ottoai.services GET /domain-age | global |
| Domain registration record | SENDER_DOMAIN_BELONGS_TO_COMPANY | 94cabba840b5a43608433765 | dns.use.x402atlas.com GET /rdap | global |
| Email deliverability | SENDER_EMAIL_DELIVERABLE | a199ad9b2fec40a369be4a59 | toolcall.click GET /t/email/validate | global |
| Places search | COMPANY_HAS_PUBLIC_PRESENCE, COMPANY_ADDRESS_MATCHES | e94abef140d107b8a85a2c69 | mpp.orthogonal.com POST /serper/places | global |
| Place reviews | COMPANY_HAS_PUBLIC_PRESENCE | 0f578d84c0005280e04160fb | mpp.orthogonal.com POST /serper/reviews | global |
| X account search | RECRUITER_ACCOUNT_EXISTS | 59808087e5a13968e715a4c9 | x402.twit.sh GET /users/search | 0.01 USD seen |
| GitHub data | CONTRIBUTED_TO_REPO, CONTROLS_GITHUB_ACCOUNT | 7369acb37483ec1a2432808c | glim.sh POST /api/v1/github/get | public repos |
| GitHub user repos | CONTRIBUTED_TO_REPO | 228b5e4d800827d5ef011f0f | stablesocial.dev POST /api/sc/github/user/repositories | public |
| AI phone call | REFEREE_CONFIRMS_PERIOD | 0824ad0470405cb1dbcab9a2 | stablephone.dev POST /api/call | E.164 numbers, do-not-call handled by provider |
| AI phone call (second) | REFEREE_CONFIRMS_PERIOD | 76fbeea935f4a46760c2faf2 | blockrun.ai POST /api/v1/voice/call | needs a wallet-owned number |
| Call transcript | REFEREE_CONFIRMS_PERIOD | cc02f976cb16c62cc23888ce | mpp.orthogonal.com GET /agentphone/v1/calls/:callId | poll until done |
| Phone number validation | referee intake | 3a10f40d6a69c613ebefc59e | api.sitecheck-api.workers.dev GET /api/phone | global |
| Send email | reference email, report delivery | b54367345e7d7cd449524a0f | stableemail.dev POST /api/send | shared relay address |

Known costs to watch: a caller-ID phone number was listed at 20 USD for 30 days (stablephone.dev POST /api/number). LinkedIn endpoints exist (0.25 USD seen for posts) but are left out: they return personal data beyond what a claim needs.

Not in the catalog: India company registry, US state company registries.
