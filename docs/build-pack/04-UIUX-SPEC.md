# Offerproof: UI and UX spec

Surface type: a working tool. It must look like it belongs to the Kite ecosystem and stay a tool, not a landing page.

## Theme tokens (captured from gokite.community with computed styles, 11 Dec 2026)
```css
:root {
  --bg: #101011;            /* page */
  --surface: #18181a;       /* cards */
  --line: #333332;          /* 1px borders */
  --ink: #fef8f0;           /* text, warm white */
  --ink-muted: #a8a39b;     /* derived: secondary text, check contrast >= 4.5:1 on --bg */
  --button-bg: #fef8f0;     /* primary button is light on dark */
  --button-ink: #101011;
  --radius-card: 16px;
  --radius-pill: 999px;
  --ok: #7bd389;            /* SUPPORTED */
  --bad: #ff7a6b;           /* CONTRADICTED */
  --unknown: #d9c27a;       /* UNVERIFIABLE */
  --skipped: #8a8a8a;       /* NOT_CHECKED */
}
```
- Font: "DM Sans", then system-ui. Body 16px. H1 40px, weight 450, letter-spacing -1.8px. Numbers in tables use tabular figures.
- Primary button: pill, padding 0 22px, height 44px, weight 500.
- Cards: `--surface`, 1px `--line`, radius 16px.
- The four verdict colours are derived, not captured. Every verdict also has a text label and an icon shape, never colour alone.
- Tailwind: map these variables in `theme.extend.colors`, `borderRadius`, `fontFamily`.

## Screens
1. **New check**: two choices side by side, "Check an offer I received" and "Prove my own history". A text area, a file drop (PDF, DOCX, TXT), a spend cap field with a default of 0.50 USD and one line saying what the cap means.
2. **Claims found**: the document on the left with each claim's text span highlighted; the claim list on the right. The user can remove a claim before paying. Removing is the only edit allowed.
3. **Plan and cost**: one row per claim: source name, country, price. Total against the cap. Claims with no source say why. One button: "Approve and run".
4. **Session approval** (only when a new Kite session is needed): explains that approval happens with the user's passkey in Kite Passport, shows the cap, waits.
5. **Running**: rows fill in as lookups finish. Spent so far against the cap.
6. **Report**: the main screen. One block per claim: the claim in the document's own words, the verdict label, the explanation, then a "receipt" line with source, time, price, and a link that opens the stored evidence fields. A summary at the top counts claims by verdict; no overall score.
7. **Consent** (candidate flow): the consent text with each lookup category as its own checkbox, nothing pre-ticked.
8. **Proof card**: issue, see expiry, copy link, revoke.
9. **Public verify page**: card status in large type (Valid, Expired, Revoked, Signature does not match), then the claims.
10. **Referees** (February): add a referee, pick call or email, see status.
11. **Spend**: ledger by case.

## States for every screen
Empty (what to do first), loading (which step is running), error (what failed and what the user can do), partial (some lookups failed: show which, do not hide the rest), success.

## Microcopy rules
- Name things as the user sees them: "company register", not "registry adapter".
- A button says what happens: "Approve and run", "Delete this check", "Revoke card".
- UNVERIFIABLE always carries its reason: "No company register available for India yet".
- Never say "safe" or "scam". Say what was found.

## Accessibility
Keyboard reachable in reading order, visible focus ring, labels on every input, verdicts readable without colour, contrast at least 4.5:1, reduced motion respected.

## Motion
Only where it shows a change the user caused: a row moving from running to done. No decorative motion.

## Review
Render and inspect at 1440, 768 and 375 wide in a real browser before a UI module is called done. Save screenshots under `evidence/ui/`.
