# Madden League Trade Calculator — Web Release v4.0

**Ruleset:** v4.4 (unchanged)
**Release theme:** League activity and trade posture FYI
**Ruleset impact:** None. Every value and verdict is calculated exactly as in v3.1.

## What's new

### League context (FYI)
In League mode, a box below the trade shows each team's situation:
- **Labels:** Win-now (.600+), Bubble, or Rebuilding (.400 or worse), with how strong it is.
- **Timing:** it counts for nothing in weeks 1–3 and grows to full strength by week 9.
- **Records:** they come from the league's current export. Correct the record or the week if the export is behind.
- **Warnings:** a human team selling players for picks while winning, or buying veterans while rebuilding, gets a warning, and the commissioner's queue flags it.
- **Information only:** it never changes a value or the verdict. It's saved with the trade and shown in Trade History.

### Commissioner: League activity
- **Needs a look:** players who changed teams between exports with no submitted trade, involving a human team. Mark each one handled, with a note.
- **Trades to check:** traded players that couldn't be matched to a Madden player (choose the right one), or that never showed up on the new team.
- Logged trades, CPU trades, signings, releases and practice-squad moves are listed under **Other moves**.

## Backend

- **Migration `20261127050000_web_v4_activity_and_posture.sql`:** the posture on trades, handled marks, and the activity and posture functions.
- **New Edge Function:** `commissioner-activity`.
- **`accept-trade`:** stores the posture. At launch it also accepted v3.1 for pages left open; a same-day maintenance update removed it, so a page left open from before the update says "Unsupported Web Release version" and the member reloads.

## Snapshot contract

`web_release: "v4.0"`. The frozen trade is unchanged; the League submission adds `posture`.

## Launch

See `docs/roadmap/v5/V5_WEB_V4.0_RUNBOOK.md`.

## Maintenance (2026-11-27)

- **Picks a team doesn't own:** when the giving team owns no pick in the chosen round and year, the "Whose pick" box now says **"None: KC doesn't own a 2029 2nd pick"**, and the message below the trade says the same, with a pointer to the commissioner's Draft picks panel. Before, the message said "Choose whose pick", which read as if a pick still had to be chosen. Display only; `web_release` stays v4.0 and cache tags move to `?v=4.0.1`.

## Hotfix (2026-11-28)

- **Submit area:** the messages that sat beside **Submit to league** (the practice note and pick messages) now sit above it.
- **Did it go through?** A result line above the button says so plainly: **"✓ Trade #12 went through"**, or **"✗ The trade did not go through: … Nothing was saved."** When the server gives no clear answer (a dropped connection, say), the page checks Trade History for the submission and reports what it finds: logged (with its number), not logged (safe to submit again), or that Trade History couldn't be checked.
- **Commissioner Draft picks, by team:** choose a **team** (and a draft, or All drafts). The panel lists the team's own picks with who holds each, and the picks it got from other teams. Previously it listed one round across all teams.
- Hotfix only: no database or function change, `web_release` stays v4.0, cache tags `?v=4.0.2`.

## Hotfix (2026-11-28, layout)

- **Commissioner Draft picks:** one column per draft year, rounds 1st to 7th running down with the owner beside each; traded picks are highlighted, and picks from other teams show "from KC". Replaces the crowded left-to-right list. Cache tags `?v=4.0.3`.

## Hotfix (2026-11-28, send a pick and last updated)

- **Commissioner Draft picks: Send a pick.** A row at the top of the panel: choose the draft, the round and whose pick it is (**Pick of**); it shows who owns it **now**; choose the **New owner** and select **Send**. Same audited save as the per-pick owner lists below.
- **Last updated:** under *Full guide & rules*, the date and time GitHub Pages last published the site (its `Last-Modified`), in the visitor's local time. Automatic; hidden if unavailable.
- Cache tags `?v=4.0.4`.

## Hotfix (2026-11-28, after a submit)

- **No false "Choose whose pick" after a trade goes through.** Submitting moves the traded picks to their new owners; the page used to refresh the "Whose pick" lists straight away, so the just-logged trade showed "Choose whose pick…" (and could show a different pick) under the green "went through" line. The lists now refresh when the trade is next edited. The trades and pick moves were always correct.
- Cache tags `?v=4.0.5`.
