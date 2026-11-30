# Validation — Web Release v5.0 / Ruleset v5.0 (+ Ruleset v4.4 in shadow)

Recorded 2026-11-29 (America/Chicago) on `release/web-v5.0`.

| Gate | Result |
|---|---|
| Ruleset v4.4 unchanged | **PASS**: `valuation.js` byte-identical to `ruleset-v4.4-baseline` |
| Ruleset v5.0 engine | **PASS**: every number in the Phase 7 proposal. The five worked trades match to 0.01 with their verdicts. With every change off, it matches v4.4 (see `REGRESSION_REPORT_v5.0.md`) |
| Automated suites | **PASS** (below) |
| Headless browser check | **PASS** (Chrome, 1,500px and 390px wide, stubbed backend): the "gives" layout, the desktop sizes (phone unchanged), the starter hint, the like-for-like Primary Read, the Owner tab and Manage panel, and the Feedback button ("Coming soon"). No page errors |
| Launch | **Done 2026-11-29** (`V5_WEB_V5.0_RUNBOOK.md`): live page shows Web Release v5.0 · Ruleset v5.0; owner entry set and sign-ups closed; cleanup #82 merged |

| Suite | Result |
|---|---|
| Ruleset v4.4 regression | 64 / 64 |
| Ruleset v5.0 (`tests/ruleset-v5.0-candidate.test.js`) | 89 / 89 |
| Browser scripts (`tests/web-league-mode.test.js`) | 281 / 281 |
| Edge Function logic (`tests/web-functions.test.mjs`) | 219 / 219 |
| **Owner mode part 1 database (new, `tests/web-v5.0-owner-db.test.py`)** | **51 / 51** |
| **Owner mode part 2 and feedback database (new, `tests/web-v5.0-owner2-db.test.py`)** | **54 / 54** |
| v4.5 shadow and curve, v4.0 activity, v3.0 picks, v2.1 teams, v2.0 league, owner toolkit | 87, 37, 64, 23, 67, 54: all PASS |
| Snallabot import (database + logic), import history, ledger, team IDs, free agents | 40 + 28, 45, 53, 22, 22: all PASS |

What the new checks establish:
- **Rulesets:** a league's official ruleset decides the engine members see, and the other one runs in shadow. A v5.0 submission must match the league's official ruleset. A correction keeps the trade's own ruleset, which the database checks on the new revision.
- **Layout:** the left box holds what team A gives (engine side B), and each score is the value of what that team gives. Values, snapshots and stored trades are unchanged.
- **Owner sign-in:**
  - Only the GitHub user ID in `site_owner` starts a session, and anyone else's sign-in is removed.
  - Only token hashes are stored.
  - A session ends after 30 days without use, on sign out, or on sign out everywhere, and an owner change ends the old owner's sessions.
  - Every owner action checks the session in the database.
- **Owner actions:**
  - The ruleset toggle needs the typed name and is audited.
  - Commissioner access is audited once per 30 minutes, and owner-opened actions are recorded as `SITE_OWNER`. "Site owner" is reserved.
  - Setup, manage, repairs and the audit log reuse the SQL owner commands.
  - A shape refit recovers a known S-curve.
  - Every league gets the seed curve.
- **Feedback:** off by default. The database checks the switch, allows 5 a day per browser and 200 across the site, trims input, and keeps the browser ID only as a hash. Only the owner can read it.
- **Access:** owner functions and tables are refused to the browser. `site_flags` and `submit_feedback` are open to members.
