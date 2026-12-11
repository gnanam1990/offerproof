# Writeup draft (fill the brackets from PROVEN.md, never from memory)

**Offerproof checks a job offer or a resume one claim at a time, and shows the paid receipt behind every answer.**

What shipped this month: [one line].

How it uses SERV: [n] graphs. Claim extractor (AGENT, SCRIPT), check planner (AGENT, DECISION, SCRIPT), verdict writer (SCRIPT), reference script (AGENT, DECISION, SCRIPT). Graph outputs are schema-checked; code decides verdicts and payments.

How it uses Kite: a Passport session with a per-case cap; [n] paid lookups per case from the Kite catalog; receipts stored per lookup; [seller endpoint if shipped].

What is proven: [real runs with dates]. What is simulated: [list]. What is assumed: [list].

Numbers: [cost per case], [share of seeded false claims caught on the labelled set].

Repo: [url], MIT. Commits: [links].
