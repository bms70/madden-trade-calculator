# Madden League Trade Calculator — Web Release v5.1

**Ruleset:** **v5.0** (official, unchanged), with Ruleset v4.4 running beside it in shadow
**Release theme:** the draft rolls over by itself, a warning when exports fall behind, members see their teams' picks, Trade History says whose pick it was, league feedback for commissioners, and the Shadow tally in Owner mode
**Ruleset impact:** **None.** Values, verdicts and stored trades are unchanged. Spec: `docs/roadmap/v5/V5_WEB_V5.1_SPEC.md`.

## What's new for members

### Draft picks these two teams own
In League mode, once both teams are chosen, a list below the trade shows the picks each team owns for the next three drafts, such as "2029: 1st, 2nd via OMH". It's read-only. The full pick table stays commissioner only.

### Whose pick it was, in Trade History
Each traded pick in Trade History names the team it originally belonged to, such as **Mid 2nd (2029, KC's pick)**. Trades logged before pick tracking show picks as before.

### Feedback to the commissioner
The **Feedback** button (switched on with this release) asks who it's for in League mode: **the site** (the site owner) or **this league's commissioner**. Practice mode sends to the site. The site owner sees both.

## For commissioners
- **The draft rolls over by itself** (turned off 2026-12-26, see Maintenance). When a complete Snallabot export shows the new draft class on rosters (100 or more rostered players whose rookie year is the current draft year), the draft is marked complete automatically: the used picks retire, the next draft becomes current, and the picks three years out are created. The contract curve refits from that export. The Draft picks panel says "Draft 2028 completed automatically from the export of ...". It happens once per draft and is recorded in the audit log. **Draft complete** still works for a league without exports or a missed signal.
- **Stale-export warning.** The top of the Commissioner tab warns when there's been no complete Snallabot export for 72 hours, or the newest one arrived incomplete, with the step to send a manual export. The site owner can change the 72 hours per league.
- **Feedback panel.** Feedback members send to the commissioner appears here. Mark it New, Seen or Done, with a note. Each mark goes in the audit log.

## For the site owner
- The Owner league list shows each league's **Shadow tally** (compared, different, v5.0 right / v4.4 right / neither, and how many wait for a call), a **stale-export warning**, and the **current draft** year.
- **Manage** has **Export warning after (hours)**, 12 to 720.
- The feedback inbox shows whether each item went to the commissioner, and the commissioner's status and note.

## Compatibility
- `accept-trade` takes Web Release v5.1 with the league's official ruleset (v5.0 or v4.4).
- Web v5.0 pages are no longer accepted (cleanup after the launch). A page left open from before the update says "Unsupported Web Release version"; reload and submit again.
- New Edge Function: `commissioner-feedback`.

## Known
- The automatic rollover is off (see Maintenance). Use **Draft complete** after each draft.

## Maintenance
- **2026-12-26, automatic draft rollover turned off; draft pick numbers stored:** Madden labels this season's rookies with next year's `rookieYear`, so the rollover would have run at the start of the new league year, before the draft, and retired that draft's picks. It's now off for every league, and its hint in Draft picks is hidden. After the draft, the commissioner selects **Draft complete**, then sends a new export so the contract curve refits. Import history also keeps each player's draft pick number, filled in for the exports whose raw data is still stored (migration `20261226190000_manual_draft_rollover_and_pick_number.sql`). No function deploy, and no values, verdicts, stored trades or pick owners change.
- **2026-11-29, like-for-like swaps could not be submitted:** since Web v5.0, a trade Ruleset v5.0 judges as a like-for-like swap (path `LIKE_FOR_LIKE_SWAP`) was refused by `accept-trade` and the database ("Evaluation mode is invalid or incomplete."), because both still allowed only the four Ruleset v4.4 paths. Both now accept it (migration `20261130020000_like_for_like_mode.sql`; redeploy `accept-trade` and `review-trade`). No values, verdicts or stored trades change.
