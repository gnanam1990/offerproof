# Program brief: Kite x SERV Builder Rewards

Source: https://gokite.community/online/kite-serv-builder-rewards-2026-12 (read 11 Dec 2026).
Runs December 2026 to February 2027. It is a monthly rewards program, not a one-shot hackathon.

## Rewards
- 5 USDC per qualifying team per month (Monthly Ship Reward).
- 15 USDC once, for earning the monthly reward in all 3 months (Streak Bonus).
- 100 USDC each month for Best Improvement, 50 USDC for the runner-up, picked by Kite and OpenServ.
- Payouts and winners by 10 Jan, 10 Feb and 10 Mar 2027.

## Requirements
1. The build includes a SERV Graph and uses Kite (Kite Passport or x402 payments).
2. Public repo with a licence (MIT recommended).
3. The repo is registered with Electric Capital in `electric-capital/open-dev-data` (KiteAI ecosystem). Work counts only after Electric Capital merges the registration.
4. Each month: at least one meaningful feature, fix or test merged into the branch named `main`, from the builder's own GitHub account.
5. An X post every 2 weeks: progress, tech stack, a SERV Graph screenshot, tagging `@openservai` and `@GoKiteAI`.
6. Avoid needless requests for new x402 services or skills in the official Kite repo.
7. Month end: submit the claim form OpenServ shares (repo, proof of Electric Capital recognition, commit links, X post links, one-line summary, wallet address).

## Fair play
- One team, one GitHub account, one payout wallet.
- Commits by bot or agent accounts do not count.
- README-only edits, whitespace changes, empty commits and version bumps do not qualify.
- GitHub account needs real history from before the hackathon.

## Judging map (Best Improvement)

| Criterion | What judges see | Where it is built |
|---|---|---|
| Depth of Kite + SERV integration | Four SERV graphs in the path; a Passport session with a per-case cap; several paid lookups per case with receipts; later a seller offering | M03, M05, M06, M07, M08, M11, M13 |
| Usefulness to real users or agents | A real offer letter checked end to end; a candidate-owned proof card; a JSON API other agents can call | M09, M10, M12, M13 |
| Code quality | Test-first modules, deterministic verdict and money logic, CI, honest README | every module, M14 |

## One improvement per month
- December: Offer Check (job seeker side) working end to end with real paid lookups.
- January: Candidate Check (candidate-owned, consent first) and the proof card.
- February: reference calls, the agent-facing API and the seller offering.
Each one is a visible, separate improvement that can be shown in the monthly claim.

## Facts about this builder (read before planning)
- The builder already has a registered repo in this program (UptimeBuyer). The rules say one team, one payout wallet, so a second repo does not earn a second monthly reward. [HUMAN] Ask the OpenServ contact whether one team may enter two repos, or which repo to claim with.
- A new repo needs its own Electric Capital registration, and December work counts only after that merge. Open the registration pull request in M00.

## Other teams (from the Kite registration pull requests since 1 Nov 2026)
Mostly x402 conformance tools and spend guards. Closest to real-world use: kitestall (seller storefront), tranche (milestone payments), errandkite (paid errands). None found doing hiring checks.
