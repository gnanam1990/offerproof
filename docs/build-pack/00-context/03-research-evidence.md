# Problem evidence

## Job seeker side: fake offers
- US FTC: reported losses to job scams rose from 90 million USD in 2020 to about 501 million USD in 2024. https://consumer.ftc.gov/consumer-alerts/2025/09/how-spot-job-scam
- First half of 2025: job scam reports up about 19% on the same period of 2024. https://fortune.com/2025/11/17/ftc-data-confirms-job-offer-text-scams-more-common-now/
- These are reported losses only; real losses are higher because most victims do not report.

## Employer side: fake candidates
- Checkr 2026 survey of 3,000 US managers: 40% interviewed a candidate later shown to use a fake identity (31% a year before); 60% of caught fraud was falsified work history, credentials or references. https://checkr.com/resources/articles/hiring-hoax-manager-survey-2026
- Equifax 2026 HR survey: 73% of HR staff meet fabricated candidate information, 24% feel very confident detecting it. https://vendordirectory.shrm.org/company/351805/whitepapers/14119/equifax-hr-survey-results-2026-navigating-resume-fraud-ai-hiring-compliance
- Caveat: both surveys are published by companies that sell screening. Treat as indicative.

## Prior art in the Hackathon Atlas (188,054 projects, last scrape 14 Nov 2026)
- Keyword search since mid-2025: 27 entries on fake job offers (3 winners, 2 with agent payments) and 63 on candidate checks (5 winners, 2 with agent payments). The hits are loose keyword matches; none is a claim-by-claim paid verification product. Semantic similarity search was NOT RUN.
- Pattern sources this idea is built from:
  - Receipts (claim-by-claim fact check with the API call shown): https://dorahacks.io/buidl/49157
  - Wage.MD (public filings turned into cited answers; "x402 API" left as next step): https://devpost.com/software/wage-md
  - Assay (reviews with no payment behind them are worthless): https://ethglobal.com/showcase/assay-qiz12
  - Florence 2026 (voice agent calling providers, Grand Prize): https://devpost.com/software/florence-2026

## Why this is not a sponsor feature
Kite ships sessions, caps, the catalog and payments. SERV ships graphs and graph testing. Neither ships claim extraction, source choice per claim, verdict rules, consent, reference calls or a proof card. Offerproof uses the sponsor features as rails and builds the hiring product on top.

## Not proven
- No user interviews. Demand outside the cited numbers is unproven.
- No check yet that job seekers will pay, or that a per-check price covers lookup cost.
