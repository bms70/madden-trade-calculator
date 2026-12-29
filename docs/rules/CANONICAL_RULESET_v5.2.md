# Madden League Trade Calculator — Canonical Ruleset Specification v5.2

**Public release:** Web Release v5.3
**Ruleset:** v5.2
**Superseded by:** Ruleset v5.3 from Web v5.4 (`CANONICAL_RULESET_v5.3.md`). v5.2 still governs corrections of trades logged under it.
**Status:** Official in Web v5.3 in every league, unless the site owner switches a league back to v4.4 (Owner mode). v4.4 runs in shadow on every League trade.
**Supersedes:** Ruleset v5.1 (`CANONICAL_RULESET_v5.1.md`), which stays in force for trades logged under it: a correction to such a trade is judged by v5.1.

## Authority

- **This document** for the one change below, `CANONICAL_RULESET_v5.1.md` for cornerstones, and `CANONICAL_RULESET_v5.0.md` for everything else.
- **Code:** `valuation-v5.js` (`VERSION = 'v5.2'`, change `futurePicks`). With that switch off, the engine is Ruleset v5.1 exactly.

## What v5.2 changes from v5.1

**One value per round for future picks.** A pick **Next year** or **Two years away** in round 1, 2 or 3 is worth the average of all 32 picks in its round. Early, Mid, Late and Unknown no longer matter.

`future value = (sum of picks 1 to 32 of the round ÷ 32) × timing`

| Round | v5.1: Early / Mid / Late / Unknown | v5.2, before timing | Next year (× 0.85) | Two years away (× 0.7225) |
|---|---|---|---|---|
| 1st | 97.2 / 85.7 / 66 / 83.9 | **79.55625** | 67.62 | 57.48 |
| 2nd | 44.2777 / 38.4624 / 33.1821 | **38.4646** | 32.69 | 27.79 |
| 3rd | 17.1773 / 15.3860 / 13.7081 | **15.3690** | 13.06 | 11.10 |

- The averages come from the v5.0 pick values: 1.01 to 1.32, 2.01 to 2.32 and 3.01 to 3.32.
- **Not changed:** current-draft picks (valued by pick number), rounds 4 to 7 (8 / 5 / 3 / 1), the timing discount, draft trade-up protection, players, posture, package credits and the verdict bands.
- **Stored label:** a future pick keeps a neutral v4.4 label (`Future 1st - Unknown`, `Mid 2nd`, `Mid 3rd`), so v4.4 can value it in shadow. The page shows it as Future 1st, 2nd or 3rd. If a trade carries another tier, v5.2 still uses the average.

## Why

Nobody knows where a pick one or two drafts away will land. The old choice let a member call his own pick Early and the other team's Late, and a 1st could move by 31 points on that alone.

**Trade-off, accepted by the commissioner (2026-12-28):** a strong team's future 1st gains and a weak team's loses. Next year's 1st was 82.6 (Early) or 56.1 (Late); both are now 67.6.
