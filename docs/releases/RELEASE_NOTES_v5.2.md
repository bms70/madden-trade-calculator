# Madden League Trade Calculator — Web Release v5.2

**Ruleset:** **v5.1** (official), with Ruleset v4.4 running beside it in shadow
**Release theme:** cornerstones fade out by position instead of losing everything at 27
**Ruleset impact:** one change, to cornerstones only. Spec: `docs/rules/CANONICAL_RULESET_v5.1.md`.

## What's new for members

A **cornerstone** is a Superstar or X-Factor rated 87 or higher. Until now, every cornerstone lost his bonus on his 27th birthday. Now it depends on his position, and it fades over two years:

| Position | Full through | Two-thirds | One-third | Gone at |
|---|---|---|---|---|
| HB | 26 | 27 | 28 | 29 |
| CB, WR, TE, S, EDGE | 27 | 28 | 29 | 30 |
| OT, DT, IOL, LB | 28 | 29 | 30 | 31 |
| QB | 29 | 30 | 31 | 32 |
| FB, K, P, LS | 26 | — | — | 27 |

- **Elite HBs** still rated above 90 keep more of it, up to the OT ages at 95 or higher.
- The extra return owed for giving up a cornerstone or an elite QB fades the same way.
- No player's value goes down. Stars aged 27 to 31 are worth up to 25% more than before.

The **Rules** tab has a new **Franchise Cornerstones** card.

## For commissioners and the site owner

- Every league on Ruleset v5.0 moves to v5.1 (in the audit log as a ruleset change by the system). A league switched back to v4.4 stays on v4.4.
- Trades keep the ruleset they were submitted under, corrections included.
- Owner mode switches a league between v5.1 and v4.4.
- The Shadow panel says **v5 right** instead of v5.0 right, and names **cornerstone age** when it drove a difference.

## Compatibility

- `accept-trade` and `review-trade` take Web Release v5.2 with Ruleset v5.1 (v5.0 and v4.4 for corrections and switched-back leagues). Web v5.1 pages are no longer accepted (cleanup after the launch): a page left open from before the update says "Unsupported Web Release version"; reload and submit again.

## Maintenance

- **2026-12-26, last season's record counts in the offseason:** posture is meant to use last season's record after the season, fading out by preseason week 3, but the calculator only read the record in the league's current export. If Madden resets records to 0-0, every team would have read as Bubble. Now, in the offseason and preseason, each team's last regular-season record is used (migration `20261226210000_offseason_posture_record.sql`), and the League context box says so. Regular-season records, values, verdict rules and stored trades don't change. `web_release` stays v5.2; cache tags `?v=5.2.1`. No function deploy.
- **2026-12-26, the contract curve refit matches the first curve:** the curve in use was made from roster and injured-reserve players, but the refit that runs after Draft complete left injured reserve out and measured each group's spread slightly narrower. Both now work the same way (migration `20261226220000_contract_curve_refit_method.sql`), including Owner mode's Compare and Refit. The current curve, today's values and stored trades don't change; it counts from the next refit. `web_release` stays v5.2. No page change and no function deploy.
- **2026-12-26, Fair Trades and required roles:** a page update; values, verdict rules and stored trades don't change. `web_release` stays v5.2; cache tags `?v=5.2.2`. No migration and no function deploy.
  - **Fair Trades tab:** a four-step routine, how to read the verdict, and four made-up trades to fix. **Try it** loads one in Practice mode with a lesson bar above the trade. A lesson trade is cleared when League mode opens, so it can't be submitted.
  - **Both roles are required for every player,** in Practice and League. The verdict says SET ROLES, and Submit stays off, until they're set. A blank role used to count as a starter, so four 76 OVR players with blank roles were FAIR for an 87 OVR Star WR; as backups they're LEAGUE-BREAKING. A correction is exempt, so older trades with blank roles can still be corrected.
  - **Commissioner flag "Check these roles":** one side gives three or more players marked as starters for their new team. The export has no depth chart, so the commissioner checks it in Madden.
  - **How to Use fix:** a Common Mistakes line still described the layout from before Web v5.0 and had the two sides backwards.
- **2026-12-26, the player card stays open:** in League mode, the first player card closed by itself when the team's roster finished loading, which hid **Pick a player**. An open card now stays open through any background redraw, and both rosters load as soon as both teams are chosen. Page only; cache tags `?v=5.2.3`.
- **2026-12-26, Pick a player has its own list:** the picker used the browser's built-in suggestion list, which didn't always report a choice, and a partly typed name was wiped. It now opens the calculator's own list of the team's players. Search by name, position or OVR, then click, tap or press Enter. Leaving the box fills a name that fits only one player. Same players and same fields as before. Page only; cache tags `?v=5.2.4`.
- **2026-12-28, large free-agent lists can be stored again:** in the offseason the free-agent list grew past what the import could store inside the API's 8-second limit. The request failed, and Snallabot's export arrived without free agents, and once without a team's roster. The two helper functions that read each player's fields can now be inlined by Postgres, and the receiver has a 30-second limit (migration `20261228190000_faster_import_history.sql`). The stored rows are the same, field for field. No page or function deploy.
- **2026-12-28, Mark current without the wait:** a complete export (every roster, the standings and the team list) can be marked current right away. The 10-minute wait now applies only to an export that isn't complete (migration `20261228200000_mark_complete_export_current.sql`). No page or function deploy.
- **2026-12-28, the calculator shows which export it's using:** in League mode, a line under the league name says where the rosters and records come from, for example *Rosters: 2027 offseason, week 4 · received Dec 28*. When the commissioner marks another export current, that page updates its rosters, records and line without a reload; members see it when they reload. Page only; cache tags `?v=5.2.5`.
