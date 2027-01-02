# Madden League Trade Calculator — Canonical Ruleset Specification v5.3

**Public release:** Web Release v5.4
**Ruleset:** v5.3
**Status:** Official from Web v5.4 in every league, unless the site owner switches a league back to v5.2 (Owner mode). v5.2 runs in shadow on every v5.3 trade (v4.4 did until January 2027).
**Supersedes:** Ruleset v5.2 (`CANONICAL_RULESET_v5.2.md`), which stays in force for trades logged under it: a correction to such a trade is judged by v5.2.

## Authority

- **This document** for the one change below, `CANONICAL_RULESET_v5.2.md` for future picks, `CANONICAL_RULESET_v5.1.md` for cornerstones, and `CANONICAL_RULESET_v5.0.md` for everything else.
- **Code:** `valuation-v5.js` (`VERSION = 'v5.3'`, change `topPicks`). With that switch off, the engine is Ruleset v5.2 exactly.

## What v5.3 changes from v5.2

**Moving up to one of the first 15 picks has a set price, with or without players in the trade.** Only the verdict changes: no pick or player value does.

### When it applies

A **human** team receives a better current-draft 1st than any it gives, and that pick is 1.01 to 1.15. Between two human teams it applies to whichever is moving up. A **CPU** team moving up is judged by v5.2: its price is never raised. Practice mode treats the User Team as human and the CPU Team as CPU.

**Exception:** if the team moving up gives an **elite player**, the whole trade is judged by v5.2. Elite means 95+ OVR, Superstar or X-Factor, a cornerstone share above 0, and an individual value of at least the pick's.

### 1.01 to 1.10

| Pick | Price ÷ pick value |
|---|---|
| 1.01 | 1.60, and at least 75 more than the best pick offered |
| 1.02, 1.03 | 1.50 |
| 1.04, 1.05 | 1.35 |
| 1.06, 1.07 | 1.25 |
| 1.08, 1.09, 1.10 | 1.15 |

- **Required target** = the package received (package credits as usual), with each 1.01 to 1.10 pick in it counted at its price. The 75-point floor is for 1.01 when it's the best pick received. If the ordinary rules protect the team moving up (it also receives the better player), the target is never below theirs.
- **FAIR maximum** = target × 1.20. The 1.5-point tolerance applies at both ends.
- **Posture:** the price uses the pick's value without the posture effect, so a warning never lowers it.

What the offer counts for:

| Asset | Counts |
|---|---|
| Draft picks | In full |
| Stars: 87+ OVR, Superstar or X-Factor, cornerstone share 1 | In full |
| Other players | 0.85 × max(0.5, 1 − 0.1 × years over 25) of their value |

- Package credits (1, .90, .75, .60, .50, .50) go to picks and stars first, by value, then to other players.
- Other players together count for at most half of (price − value of the best pick offered).
- **1.01 to 1.03** also need a second 1st-round pick (any year) in the offer, or a star. Without either, the trade is at least 10% outside (UNFAIR).

### 1.11 to 1.15

The window slides in a straight line from the 1.10 price (1.15 to 1.38 of what's received) to the ordinary v5.2 window, which it reaches at 1.16. All assets count as usual. It doesn't apply when a cornerstone is given, or when the ordinary rules already protect the team moving up.

### Not changed

1.16 and later, rounds 2 to 7, future picks, individual values, package credits, posture, player protection and the verdict bands.

### Records

The evaluation path is `TOP_PICK`. `required_target` and `fair_maximum` are the target and maximum above. The adjusted values shown are the ordinary ones, so an offer with other players counts for less than its adjusted value.

## Why

The commissioner wants a move up to cost more the closer it gets to 1.01, and for picks to carry it (2026-12-28). Real trades for top picks cost far more than the value gained: priced with this calculator, the first pick cost 1.20 to 1.94 times its value (1995 to 2023), and picks 2 and 3 about 1.8 times (2018 to 2025). The prices here sit below the highest of those, because this is a game.

**Accepted with it:** all 26 logged trades keep their v5.2 verdicts, but none that still counts involved 1.01 to 1.15, so the shadow calls will be the first real test.
