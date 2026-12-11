# Offerproof: product requirements

## Problem
Hiring runs on documents nobody checks. A job seeker cannot tell a real offer from a scam before sharing bank details or paying a "fee". An employer cannot tell a real work history from an invented one. Checking by hand means finding a different source for every statement, and most people skip it.

## Users
- Asha, job seeker. Got an offer by email from a company she has not heard of. Wants to know in minutes whether the company, the recruiter and the terms are real.
- Ravi, candidate. Wants to prove his own history once and share that proof with every employer.
- Meera, founder of a 12-person company. Hires without an HR team. Wants to see a candidate's proof before the final interview.
- A recruiting agent (software). Needs a machine-readable answer to "is this offer or this candidate card valid" and can pay per call.

## Goals
1. Turn any offer letter or resume into a list of single, checkable claims.
2. For each claim, buy the cheapest sufficient proof through Kite Passport, inside a spend cap the user set.
3. Return one verdict per claim with the source, the time, the price paid and the receipt.
4. Let a candidate own a signed proof card that expires and can be verified by anyone.
5. Expose the same check to other agents as a paid call.

## Non-goals
- No overall "trust score" for a person. Verdicts are per claim.
- No checks on a person without that person's consent.
- No criminal record, credit, health, immigration or social media sentiment checks on people.
- No automated hire or reject decision.
- No new x402 service requested from the official Kite repo.
- No custody of user funds beyond the Passport session the user approved.

## Verdict vocabulary (fixed)
- SUPPORTED: a paid source confirms the claim.
- CONTRADICTED: a paid source says otherwise. The conflicting value is shown.
- UNVERIFIABLE: no source available for this claim or country, or the source failed. The reason is shown.
- NOT_CHECKED: skipped because of the spend cap or missing consent.
There is no verdict without a source record.

## User stories and acceptance

### US-1 Offer Check (December)
As a job seeker I paste or upload an offer and get a claim-by-claim report.
- Given an offer naming a UK company, when I run a check with a 0.50 USD cap, then I see each claim with its verdict, source name, lookup time and price, and the total is at most 0.50 USD.
- Given the company number in the letter does not match the registry name, then that claim is CONTRADICTED and both values are shown.
- Given the sender's email domain was registered 9 days ago, then the "sender domain" claim shows the creation date and is flagged by rule R-DOMAIN-AGE.
- Given the company is in a country with no registry in the catalog, then the claim is UNVERIFIABLE with the reason "no registry source for <country>".
- Given the cap is reached, then remaining claims are NOT_CHECKED and no further payment is made.

### US-2 Candidate Check (January)
As a candidate I check my own resume and get a proof card.
- No lookup runs until I accept a consent text that lists each category of lookup. The consent record stores text version, time and my chosen scope.
- Given a GitHub handle I prove I control (a gist or profile text containing a one-time code), then "contributed to repo X" claims are checked against public commit data.
- Given a past employer name and country, then "employer existed during those years" is checked against the registry.
- I can delete my case; after deletion only the spend ledger rows remain, with no personal data.

### US-3 Proof card (January)
- The card lists claims and verdicts, issue time, expiry, and a signature. It contains no raw documents.
- A public page and a JSON endpoint verify the signature and show whether the card is valid, expired or revoked.
- I can revoke my card at any time.

### US-4 Reference check (February)
- A referee is contacted only after the candidate adds them and consents.
- A phone call states at the start that it is an automated call, who it is on behalf of, and that it is recorded if recording is on. The referee can refuse; refusal is recorded as UNVERIFIABLE, not as a negative.
- The call result is stored as structured answers to fixed questions (worked together: yes/no, period, role). Free-text opinions are not stored.
- If calling is unavailable, an email with a signed reply link is used.

### US-5 Agent API and seller offering (February)
- `POST /v1/verify/card` returns validity for a card id, free.
- `POST /v1/check/offer` is a paid x402 endpoint that returns the claim report as JSON.
- The seller agent is listed in the Kite agent directory if spike S5 passes.

## Feature list by module
See `05-modules/`. M00 to M09 form the December release, M10 and M12 January, M11, M13 and M14 February.

## Revenue model (hypothesis, not validated)
- Job seeker: free first check, then pay lookup cost plus a small margin per check.
- Candidate card: one price per card issue.
- Agents: per call through x402.
The ledger records lookup cost per case so margin can be measured from day one.

## Success measures
- On the labelled sample set (M14), share of seeded false claims that come back CONTRADICTED, and share of true claims that come back SUPPORTED.
- Median lookup cost per case, and share of cases finished under the cap.
- Share of claims UNVERIFIABLE, by country.
- Zero payments outside a session cap. Zero lookups without consent.

## Risks
See `08-reference/risk-register.md`. The top three: personal data and background-check law, lookup cost exceeding what a user will pay, thin registry coverage outside Europe.

## Scope cut order
See `08-reference/cut-list.md`.
