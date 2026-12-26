# Madden League Trade Calculator — Canonical Ruleset Specification v5.0

**Public release:** Web Release v5.0
**Ruleset:** v5.0
**Superseded by:** Ruleset v5.1 from Web v5.2 (`CANONICAL_RULESET_v5.1.md`). v5.0 still governs corrections of trades logged under it.
**Status:** Official from Web v5.0 to v5.1 in every league, unless the site owner switches a league back to v4.4 (Owner mode). The ruleset that isn't official runs in shadow on every League trade.
**Supersedes:** Ruleset v4.4 (`CANONICAL_RULESET_v4.4.md`), which stays in force for trades logged under it: a correction to such a trade is judged by v4.4.

## Authority

- **Rules and values:** `docs/roadmap/v5/V5_PHASE7_PROPOSAL.md` (agreed 2026-11-28; Gate C), with the decisions recorded there since (durability kept as proposed, 2026-11-29; two edge cases under *Engine notes*).
- **Code:** `valuation-v5.js` (from Web v5.2: the same engine with the `cornerstone` switch off). The values are unchanged from the shadow-mode candidate (`v5.0-candidate.1`, Web v4.5).
- **Full worked reference:** *Ruleset v5.0 Complete Reference* (the candidate reference, kept in the owner's project notes); its numbers are the ones below.
- If this document disagrees with the proposal or the engine, those govern and this document is corrected.

## What v5.0 changes from v4.4

Everything not listed is unchanged from v4.4 (OVR star curve, dev × age, cornerstone scarcity, early career, role, QB-to-QB age context, timing, package credits, protection tiers and premiums, the 5% FAIR window, verdict bands, Fairness Score).

| # | Change | Rule |
|---|---|---|
| 1 | **Trade posture** (human vs CPU only) | A Win-now CPU team's **Starters** it gives up count × (1 + 0.04π × s), up to +12.57%. A human team with a posture warning, in a trade with a CPU team, has what it receives count × (1 − 0.015π × s), up to −4.71%. s = record strength × timing (the v4.0 FYI). Nothing between two human teams; CPU posture never lowers a price |
| 2 | **Long snapper** | LS × 0.50 (as K and P) |
| 3 | **Draft picks** | 1.17–1.32: 80 − 1.5 × (slot − 16), so 1.32 = 56. Rounds 2 and 3 per pick: 2.01 = 47 → 2.32 = 31 and 3.01 = 18 → 3.32 = 13, geometric. Without a pick number, Early / Mid / Late = the average of picks 1–10 / 11–21 / 22–32 (2nd 44.2777 / 38.4624 / 33.1821; 3rd 17.1773 / 15.3860 / 13.7081). 4th–7th = 8 / 5 / 3 / 1. Future 1sts and timing unchanged |
| 4 | **Durability** | Injury rating 88+ or blank × 1.00; linear to × 0.92 at 75; × 0.92 below |
| 5 | **Aging by position** | Decline starts (under 80 / 80+ OVR): HB 28 / 29; WR, CB, S, LB, EDGE, FB 30 / 31; OT, IOL, TE, DT, QB 31 / 32; K, P, LS 33 / 34. Rates unchanged (k = 0.105 under 80, 0.08 for 80+) |
| 6 | **Contract** (replaces the cap tiers) | Usual cap hit by position, OVR and group (true rookie = 0 years in league, else 1+) from the league's S-curve; z = ln(cap ÷ usual) ÷ spread; e = erf(\|z\| ÷ √2). Contract = 1.10 × (1 ± 0.05 × e × w), + for a bargain, − for pricier; w = 11/16 in the last contract year. Pricier contracts keep 1 − e/4 of the control premium. Blank (or $0) cap hit = usual (× 1.10). Groups under 10 players use the position's pooled fit. The curve is league data, refit on the first complete export after Draft complete (shape held) |
| 7 | **Verdict rules** | Same-position best players within 5% of each other → even path (like-for-like swap). Point tolerance: a package may be up to 1.5 adjusted-value points outside the FAIR window before it counts as outside; distances and corrections are measured from the window edge ± 1.5 |

Blank years left counts as the last contract year (× 11/16), as v4.4 reads a blank as 1 year.

## Rulesets in a league

- Each league has an **official ruleset** (`v5.0` by default). Members see it; the other ruleset's result is stored with every League trade (`trades.shadow`) for the commissioner's Shadow panel, permanently.
- A submission must use the league's official ruleset. A correction uses the trade's own ruleset.
- The site owner can switch a league's official ruleset (audited `RULESET_CHANGED`).
