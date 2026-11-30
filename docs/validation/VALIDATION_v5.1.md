# Validation — Web Release v5.1 / Ruleset v5.0 (+ Ruleset v4.4 in shadow)

Recorded 2026-11-29 (America/Chicago) on `release/web-v5.1`.

| Gate | Result |
|---|---|
| Ruleset v4.4 unchanged | **PASS**: `valuation.js` byte-identical to `ruleset-v4.4-baseline` |
| Ruleset v5.0 unchanged | **PASS**: `valuation-v5.js` not changed in this release |
| Automated suites | **PASS** (below) |
| Headless browser check | **Not run** in this session (not permitted in the build environment). Check the new pieces on the live site after launch (runbook steps 8–12) |
| Launch | **Done 2026-11-29** (`V5_WEB_V5.1_RUNBOOK.md`): migration and twelve functions deployed before the merge; release PR #90; this cleanup accepts only Web Release v5.1 |

| Suite | Result |
|---|---|
| Ruleset v4.4 regression | 64 / 64 |
| Ruleset v5.0 (`tests/ruleset-v5.0-candidate.test.js`) | 89 / 89 |
| Browser scripts (`tests/web-league-mode.test.js`) | 306 / 306 (18 new) |
| Edge Function logic (`tests/web-functions.test.mjs`) | 242 / 242 (23 new) |
| **Web v5.1 database (new, `tests/web-v5.1-db.test.py`)** | **51 / 51** |
| Owner mode part 1 and part 2 | 51, 54: all PASS |
| v4.5 shadow and curve, v4.0 activity, v3.0 picks, v2.1 teams, v2.0 league, owner toolkit | 87, 37, 64, 23, 67, 54: all PASS |
| Snallabot import (database + logic), import history, ledger, team IDs, free agents | 40 + 28, 45, 53, 22, 22: all PASS |

`tests/web-v3.0-picks-db.test.py` changed one check on purpose: a new season alone no longer makes the rollover hint true (Web v5.1 waits for the draft class).

What the new checks establish:
- **Rookie fields:** each export's players keep their rookie year and draft round.
- **Rollover signal:** not due during the season, nor at the start of the new league year before the draft (64 rookies), nor from an incomplete export. Due at 128 rookies in a complete export.
- **Automatic rollover:**
  - The members' curve read rolls the draft over: picks retire and are created, it's audited once as `SYSTEM` with the export and rookie count, and the curve refits from that export once.
  - It never runs twice for one draft (members' read, Commissioner, Owner list). A manual Draft complete still works and is labelled as such.
  - Members can't call it directly.
- **Export status:** stale with no complete export, fresh after one, flagged when the newest export arrived incomplete, stale at 80 hours against 72. The Owner setting accepts 12–720 hours, clears the warning at 96 and is audited.
- **Owner list:** the Shadow tally matches the Commissioner panel's rules (human-vs-CPU, current result, different verdict, by call, waiting). The export status and current draft year are included. Web v5.0 owner actions still work through the new function.
- **Pick origins:** Trade History returns each traded pick's year, round, original team and whether it was the giving team's own.
- **League feedback:** site by default, league needs a league, unknown audiences refused. The commissioner sees only their league's league feedback, and marks it New / Seen / Done with a note (audited; owner-opened sessions as Site owner). Site feedback and other leagues' feedback are refused. The owner inbox shows everything and filters by audience.
- **Ruleset check:** a v5.1 submission must use the league's official ruleset, like v5.0.
- **Access:** the new internal functions can't be called by members or the service role. Members keep the curve, history and feedback.
- **Page:**
  - Rollover notice, stale-export alert wording, the Commissioner Feedback panel (escaped, needs a name, marks with a note).
  - Members' Draft picks (shown for the two teams, hidden while correcting or without tracking).
  - Pick origin labels, the feedback audience (Practice: site only; League: site or commissioner).
  - The Owner card's tally, stale warning and hours setting.
