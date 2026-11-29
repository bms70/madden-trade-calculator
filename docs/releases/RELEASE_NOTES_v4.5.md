# Madden League Trade Calculator — Web Release v4.5

**Ruleset:** v4.4 (official, unchanged) · Ruleset v5.0 **candidate** in shadow mode
**Release theme:** Ruleset v5.0 shadow mode and the League-mode player picker (Phase 8)
**Ruleset impact:** None for members. Every value and verdict members see is calculated exactly as in v4.0.

## What's new

### Player picker (League mode)
- **Pick a player** on every player row: start typing a name and choose from the team giving the player, taken from the league's latest export (active roster, IR and practice squad, tagged).
- It fills name, position, OVR, age, dev trait, cap hit, years left, years in league and the new **injury rating**. The two roles stay yours to choose.
- **Every field stays editable.** A field changed after a pick is marked **edited**, and the commissioner's queue shows **Hand-edited** with the fields.
- A picked player is linked in the trade ledger straight away, with no name matching.
- Long snappers aren't listed yet: the official ruleset doesn't value them until Ruleset v5.0.

### Injury rating (League mode, optional)
Filled by the picker or typed. It doesn't change today's verdict; only the Ruleset v5.0 candidate uses it.

### Shadow mode (commissioner)
- Every League submission also stores what the **Ruleset v5.0 candidate** (`valuation-v5.js`) makes of the trade. Members never see it.
- **Commissioner → Shadow**: the trades where v5.0 and v4.4 disagree (a different verdict, or the balance moves 2 points or more), what drove each difference, a per-asset table, and a call on each trade (**v4.4 right / v5.0 right / neither**). A tally counts toward Gate D (15 human-vs-CPU trades). **Recompute** values older trades; a saved correction recomputes its trade.
- The review queue flags **v5 differs**.

### Contract curve as league data
The Ruleset v5.0 candidate's "usual pay" curve is stored per league, seeded from the 2027 week 9 fit, and refits itself on the first complete export after **Draft complete**.

## Backend

- **Migrations:** `20261129010000_web_v4_5_shadow_and_curve.sql` (shadow, calls, contract curves) and `20261129020000_web_v4_5_player_picker.sql` (the picker's roster read; ledger link for picked players).
- **New Edge Function:** `commissioner-shadow`.
- **`accept-trade`:** accepts v4.5 (and v4.0 until the cleanup step), checks the injury rating and the picker's source on each asset, and stores the shadow result (a malformed one is dropped, never blocking the trade).
- **`review-trade`:** accepts v4.5 corrections.

## Snapshot contract

`web_release: "v4.5"`. Each asset adds `injury` (`''` unless entered) and `source` (`null` unless the player was picked: `{ roster_id, snapshot_id, season, week, status, filled, edited }`). The League submission adds `shadow`.

## Launch

See `docs/roadmap/v5/V5_WEB_V4.5_RUNBOOK.md`.

## Maintenance (2026-11-29)

- **Only v4.5 accepted:** `accept-trade` and `review-trade` no longer take v4.0 (runbook step 11). A page left open from before the update says "Unsupported Web Release version"; the member reloads and submits again.
