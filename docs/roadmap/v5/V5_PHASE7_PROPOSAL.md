# V5_PHASE7_PROPOSAL: Ruleset v5.0 candidate

**Status:** Phase 7 proposal, agreed with the site owner on 2026-11-28. Next: **Gate C** (this document), then shadow mode in Web v4.5 (Phase 8) and league approval (Gate D).
**Baseline:** Ruleset v4.4, which stays official until v5.0 is approved.
**Scope:** seven changes: six to valuation and one to the verdict rules. Development trajectory was dropped (v4.4 already rewards youth).

Starting values are set by judgment, checked against the league's own data where it exists (the contract curve and durability use all 1,698 rostered players), and calibrated on the five logged human-vs-CPU trades. **Five trades can show which direction is right, but they can't prove the exact numbers.** Shadow mode settles the fine-tuning.

## Ground rules (unchanged)

- Every input can be entered by hand. The player picker (Web v4.5) fills them from the export, and every field stays editable.
- Nothing weakens premium-asset protection (elite young QBs, young stars, rookies, high 1sts).
- Calibration uses **human-vs-CPU trades only**. Trades between two humans are left out: if one owner gets the better of another, that's part of the game.

---

## 1. Trade posture (human vs CPU only)

Strength `s` (0–1) is the v4.0 FYI value: record strength × timing (none in weeks 1–3, full by week 9, offseason fade by stage).

| Situation | Effect |
|---|---|
| **CPU team is Win-now** | Each **Starter** it gives up (current role) counts ×(1 + **4π%** × s), up to **+12.57%** |
| CPU team is Rebuilding or Bubble | None. Posture can only raise a CPU team's price |
| **Human team gets an FYI warning** (selling while winning, buying vets while rebuilding) **in a trade with a CPU team** | What it receives counts ×(1 − **1.5π%** × s), up to **−4.71%**, so it needs a bit more for FAIR |
| Two human teams | None. The FYI warning still shows (information only) |

## 2. Long snapper

`LS` joins the positions at **×0.50** (same as K and P). The export's position mapping also gains LS; 35 long snappers currently show no position.

## 3. Draft pick values

**Round 1:** 1.01–1.16 are unchanged. From 1.17 the value falls **1.5 a pick** (instead of 2), so **1.32 = 56** (was 50).

**Rounds 2 and 3 (current draft):** a value for every pick, falling about 1.3% a pick:

- round 2: `47 × (31/47)^((n−1)/31)`, from **2.01 = 47** to **2.32 = 31**
- round 3: `18 × (13/18)^((n−1)/31)`, from **3.01 = 18** to **3.32 = 13**

**Rounds 4–7:** 4th **8**, 5th **5**, 6th **3**, 7th **1** (were 7 / 5 / 3 / 2).

| Pick | 1.20 | 1.24 | 1.28 | 1.32 | 2.01 | 2.10 | 2.16 | 2.24 | 2.32 | 3.01 | 3.10 | 3.16 | 3.24 | 3.32 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| v4.4 | 72 | 64 | 56 | 50 | 30 | 30 | 26 | 22 | 22 | 16 | 13 | 13 | 10 | 10 |
| **v5.0** | 74 | 68 | 62 | **56** | **47** | 41.7 | 38.4 | 34.5 | **31** | **18** | 16.4 | 15.4 | 14.1 | **13** |

The shape follows how the league's draft actually plays out:
- rounds 1 and 2 form one pool of real players, so **1.32 → 2.01 drops 9**
- **round 3 is where it falls off: 2.32 → 3.01 drops 13**
- rounds 4–7 are toss-ups

**Without a pick number** (future picks, or a current pick entered without its number), Early / Mid / Late use the round's average:

| | Early | Mid | Late |
|---|---|---|---|
| 2nd | **44.28** (was 30) | **38.46** (was 26) | **33.18** (was 22) |
| 3rd | **17.18** (was 16) | **15.39** (was 13) | **13.71** (was 10) |

Future 1sts are unchanged. Timing discounts are unchanged: ×0.85 next year, ×0.7225 two years away.

## 4. Durability (new input: injury rating)

| Injury rating | 88+ | 86 | 84 | 82 | 80 | 78 | 75 or lower | blank |
|---|---|---|---|---|---|---|---|---|
| Multiplier | ×1.00 | ×0.988 | ×0.975 | ×0.963 | ×0.951 | ×0.938 | **×0.92 floor** | ×1.00 |

It's a straight line from 88 to 75. League ratings run 74–99 with a median of 89: 62% of players are unaffected, and the league-wide average is −0.85%.

## 5. Aging by position

Decline starts at a different age by position. Players **80+ OVR get one extra year**, as in v4.4. Decline rates are unchanged: about 10% a year under 80 OVR (k = 0.105), about 8% for 80+ (k = 0.08).

| Group | HB | WR / CB / S / LB / EDGE / FB | OL / TE / DT | QB | K / P / LS |
|---|---|---|---|---|---|
| Decline starts (under 80 / 80+) | 28 / 29 | 30 / 31 | 31 / 32 | 31 / 32 | 33 / 34 |

## 6. Contract value (replaces the five cap tiers)

1. **What's normal:** the usual cap hit for a player's **position, OVR and group**. The group is **true rookies (0 years pro)** or **1+ years**; rookies are paid by draft slot, not OVR. It follows an **S-curve**: a floor of about $1–1.5M on minimum deals, a steep climb from about 78 to 92 OVR, then a ceiling near $20M. The curve shape is shared, with an offset per position and group. Groups with fewer than 10 players use their position's combined fit. Data: [`data/contract-curve-2027-wk9.json`](data/contract-curve-2027-wk9.json).
2. **How unusual:** `z = ln(cap ÷ usual) ÷ spread`, where the spread is the league's own for that group. The effect `e = 2Φ(|z|) − 1` (0 at the usual price, close to 1 for an extreme contract) follows the bell curve.
3. **How much it matters:**
   - cap factor = **×1.10 × (1 ± 5% × e × w)**: up for bargains, down for overpays, so between ×1.045 and ×1.155
   - **×1.10 at the usual price** keeps players and picks in today's balance (v4.4's tiers average ×1.11 across the league)
   - `w` = **11/16 in a contract's last year**, otherwise 1
4. **Contract length:** an overpaid contract loses up to **¼** of its contract-control bonus (× (1 − e/4)). Bargains keep it all.
5. **Blank cap hit:** usual price (×1.10).
6. **Refit** automatically at **Draft complete** each season, frozen in between. In-season contract changes run about 0.5% of players per export, and each player's own contract is always current. Owner mode adds a manual refit. Each season's fit is kept so any trade can be re-checked.

**Examples** (current curve):

| Player | Usual | Actual | v4.4 cap factor | v5.0 |
|---|---|---|---|---|
| Fulton, CB 80, 1 yr left | $3.33M | $2.00M | ×1.15 | ×1.12 (bargain, last-year weight) |
| Ed Oliver, DT 82 | $3.99M | $5.00M | ×1.15 | ×1.08 (a little pricey) |
| Watson, CB 81 | $3.78M | $6.54M | ×1.08 | ×1.06 (overpaid) |
| Jackson, IOL 79 | $3.17M | $5.00M | ×1.15 | ×1.07 (overpaid) |

## 7. Verdict rules

Two fixes to v4.4's windows, so that small differences can't flip a verdict:

1. **Like-for-like swap.** If both sides' best players play the **same position** and are within **5%** in value, the trade is judged on the **even window** (as an exact tie is in v4.4), with no best-player premium. A different-position best player still earns the side that gives him up its premium.
2. **Point tolerance.** A package may sit up to **1.5 adjusted-value points** outside the FAIR window before it counts as outside it. Distance is measured from the window edge plus 1.5 points. This stops a 1-point late-round pick from deciding a small trade.

Everything else is unchanged: the 5% FAIR window, the QUESTIONABLE and UNFAIR limits, the protection tiers and premiums, and DRAFT_ONLY.

---

## Worked examples: the five logged trades

All are human vs CPU. Adjusted values are what each team receives.

| Trade | Team receiving A | A: v4.4 → v5.0 | Team receiving B | B: v4.4 → v5.0 | Verdict v4.4 → v5.0 | Owner's call |
|---|---|---|---|---|---|---|
| #12 | DAL (CPU) | 46.75 → 47.46 | PHI (human) | 40.94 → 39.60 | FAIR → **QUESTIONABLE**, 0.5% outside | Q, very close to fair ✓ |
| #15 | SEA (human) | 33.16 → 30.09 | SF (CPU) | 37.06 → 37.02 | FAIR → **QUESTIONABLE**, SF favored, 2.2% outside | SF a little ahead, Q ✓ |
| #16 | SEA (human) | 2.55 → 2.55 | CHI (CPU) | 2.55 → 2.55 | FAIR → FAIR | ✓ |
| #18 | OMH (human) | 13.57 → 12.54 | IND (CPU) | 14.22 → 14.01 | FAIR → FAIR (QB swap) | ✓ |
| #19 | DEN (CPU) | 7.72 → 6.81 | OMH (human) | 8.88 → 9.30 | FAIR → FAIR (posture applied: OMH warned) | ✓ |

**Asset detail:**

| Trade | Asset | v4.4 | v5.0 | Why |
|---|---|---|---|---|
| #12 | Watson CB 81 (28) | 32.90 | 31.56 | Overpaid (z 0.95) |
| #12 | Woods S 79 (32) | 9.37 | 9.31 | Bargain; S decline starts at 30, as in v4.4 |
| #12 | Late 3rd, two years away | 7.22 | 9.90 | Late 3rd 10 → 13.71 |
| #12 | Ed Oliver DT 82 (29) | 34.64 | 32.40 | Slightly pricey (z 0.40); ×1.10 center vs v4.4's 1.15 |
| #12 | 4th | 7.00 | 8.00 | 4th 7 → 8 |
| #15 | Jackson IOL 79 (24) | 33.16 | 30.09 | Overpaid (z 0.81), 3 years |
| #15 | Fulton CB 80 (28) | 30.26 | 29.57 | Bargain, but in his last year (11/16) |
| #15 | 4th, two years away | 5.06 | 5.78 | 4th 7 → 8 |
| #18 | Klubnik QB 69 (24) | 12.27 | 11.89 | Slight bargain |
| #18 | Haynes King QB 69 (24) | 12.27 | 12.06 | Bargain ($1.07M vs $2.31M usual) |
| #18 | 7th, two years away | 1.44 | 0.72 | 7th 2 → 1 |
| #19 | Maddox S 72 (31) | 6.42 | 6.16 | About usual price (×1.10 vs 1.15) |
| #19 | 5th next year, 4th two years away | 4.25, 5.06 | 4.12, 5.60 | 4th 7 → 8; OMH's posture warning (×0.969) |

## What changes overall vs v4.4

- **Players at the usual price lose about 4%** against picks: ×1.10 vs v4.4's ×1.15 for anyone under the tier line. Bargains lose less or gain. Overpaid players lose up to about 9%, slightly more on long contracts.
- **2nds and 3rds are worth more**: 2nds by about 50% (2.01: 30 → 47); 3rds by about 7–37%, most at the late end. Late 1sts are worth up to 12% more. 7ths are worth half as much.
- **Older HBs** decline from 28 or 29. **QBs, OL, TE and DT** keep value a year longer, and **K / P / LS** two years longer.
- **Verdicts** are steadier: like-for-like swaps and small trades no longer flip on fractions of a point.

## Data the calculator needs

| Input | Source | New? |
|---|---|---|
| Injury rating | Export (`injuryRating`), or typed | **New field** |
| Years pro (0 = true rookie) | Already "Years in league" | Now also picks the contract group |
| Cap hit, years left | Already entered | Read against the curve |
| Team posture (record, week, stage) | Already stored with each submission since v4.0 | Now affects value, human vs CPU only |
| Contract curve | Fitted from the export at Draft complete | New league data, kept per season |

## Shadow mode plan (Phase 8, Web v4.5)

- **v5.0 candidate engine** in its own file, running next to v4.4 on every League submission. Members still see v4.4 only.
- **Player picker** in League mode fills every field from the export, including the injury rating. Fields edited by hand are flagged.
- **Stored with each trade:** the v5.0 values, verdict and distance alongside v4.4's.
- **Commissioner view:** a **Shadow** list of trades where v5.0 and v4.4 disagree, with what drove the difference (contract, picks, aging, durability, posture or verdict rule).
- **Review:** every human-vs-CPU trade where they disagree gets a call from the commissioner or owner ("v4.4 right", "v5.0 right", "neither"), like the calls made for this proposal.
- **Gate D:** v5.0 is right at least as often as v4.4 on the disagreements, with no case where it clearly fails premium-asset protection, over at least **15 human-vs-CPU trades**, or one full season, whichever comes first. Then tuning and league approval.
- **Release (Phase 9):** Web v5.0 + Ruleset v5.0, together with the "gives" layout, Owner mode and the feedback button ("coming soon").

## Caveats

- **Five trades** set the verdict-rule and contract-range numbers. The settings aren't on a knife edge (the near-tie works from 3% to 5%; ±7.5% with no length hit gives the same verdicts), but shadow mode should confirm them.
- **Contract data** comes from a fantasy-draft league in year 2, so veteran contracts are still partly fantasy-draft artifacts. Refits at each Draft complete move the curve toward normal Madden pay.
- **Durability and aging** are judgment-based; league-wide calibration (Phase 6 part 2) follows the first offseason export.
- **Worked examples leave out injury ratings.** The five trades were logged before the field existed, so the values above have durability ×1.00. With each player's rating from the export at the time, #12, #16 and #18 are unchanged, #15 stays QUESTIONABLE (1.7% outside, SF favored), and **#19 becomes QUESTIONABLE** (3.3% outside: Maddox's injury rating is 81, and #19 was on the edge). Decided 2026-11-29: keep durability as proposed; #19 is a known disagreement for shadow mode.

## Engine notes (Phase 8, 2026-11-29)

The candidate engine is `valuation-v5.js`, checked by `tests/ruleset-v5.0-candidate.test.js` (fixtures: `tests/fixtures/v5-worked-trades.json`). It reproduces every worked example above, and with all seven changes switched off it matches v4.4 exactly. Two cases the rules didn't spell out:
- **Blank years left** counts as the last contract year (×11/16 weight), as v4.4 reads a blank as 1 year.
- **A cap hit of $0** is read as blank (usual price, ×1.10), not as the biggest possible bargain.
