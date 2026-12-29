# Madden League Trade Calculator — Canonical Ruleset Specification v5.1

**Public release:** Web Release v5.2
**Ruleset:** v5.1
**Superseded by:** Ruleset v5.2 from Web v5.3 (`CANONICAL_RULESET_v5.2.md`). v5.1 still governs corrections of trades logged under it.
**Status:** Official in Web v5.2 in every league, unless the site owner switches a league back to v4.4 (Owner mode). v4.4 runs in shadow on every League trade.
**Supersedes:** Ruleset v5.0 (`CANONICAL_RULESET_v5.0.md`), which stays in force for trades logged under it: a correction to such a trade is judged by v5.0.

## Authority

- **This document** for the one change below, and `CANONICAL_RULESET_v5.0.md` for everything else.
- **Code:** `valuation-v5.js` (`VERSION = 'v5.1'`, change `cornerstone`). With that switch off, the engine is Ruleset v5.0 exactly.

## What v5.1 changes from v5.0

**Cornerstone ages by position, with a fade.** Under v5.0 every cornerstone (87+ OVR, Superstar or X-Factor) was full through age 26 and nothing at 27, at every position. In v5.1 the age depends on the position, and the treatment fades in a straight line. The OVR and dev trait rules are unchanged.

| Position | Full through | Two-thirds | One-third | Gone at |
|---|---|---|---|---|
| HB | 26 | 27 | 28 | 29 |
| CB, WR, TE, S, EDGE | 27 | 28 | 29 | 30 |
| OT, DT, IOL, LB | 28 | 29 | 30 | 31 |
| QB | 29 | 30 | 31 | 32 |
| FB, K, P, LS | 26 | — | — | 27 |

`share = clamp((gone − age) ÷ (gone − full), 0, 1)`

- **Value:** scarcity = `1 + 0.25 × share` (was 1.25 or 1).
- **Verdict protection:** Cornerstone acquisition multiplier = `1.10 + 0.10 × share`. Elite QB (a cornerstone QB rated 90+) = `1.10 + 0.20 × share`. The tier name stays while share is above 0; after that the player is Standard (1.10).
- **Elite HB protection:** an HB's share moves toward the OT row as his OVR goes from 90 to 95: `share = HB + (OT − HB) × clamp((OVR − 90) ÷ 5, 0, 1)`. At 90 or below he follows the HB row, at 95 or higher the OT row. It shrinks by itself if his rating drops.

Nothing else changes: dev trait × age, aging, contract, picks, durability, posture, package credits and the verdict bands are v5.0's.

## Why

In the season 2027 exports, no rostered player lost OVR before week 19, and nobody under 26 lost any then. Players rated 80+ kept gaining at 27–29 at most positions, and top QBs, DTs, IOL and LBs are mostly 29 or older. The one-birthday cutoff cost the league's 15 age-26 cornerstones 35% on average at 27; under v5.1 it's 19%, and by 30 the two rulesets are about the same (−52% and −51%). The position groups and ages were set by the commissioner (2026-12-26).

**To review after the first full offseason of exports:** whether positions other than CB and OT lose ratings, and at what ages.
