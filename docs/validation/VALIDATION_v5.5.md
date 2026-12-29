# Validation — Web Release v5.5 (Ruleset v5.3, + Ruleset v4.4 in shadow)

Recorded 2026-12-29 (America/Chicago) on `release/web-v5.5`.

| Gate | Result |
|---|---|
| Rulesets unchanged | **PASS**: `valuation.js`, `valuation-v5.js` and `ruleset.js` are identical to Web v5.4 |
| Saved trade evaluation unchanged | **PASS**: the stored snapshot has the same fields; the rule result is kept beside it |
| Rules off | **PASS**: no stored trade changes, and every verdict is still logged |
| Automated suites | **PASS** (below) |
| Browser check | **PASS**, 32 / 32: Chrome against a scratch database with these migrations and functions. Settings, captains (one save for all of them), every rule result, a vote, a blocked trade logged by the commissioner, Trade History, Practice, and phone size; no page errors |
| Launch | **Done 2026-12-29** (`V5_WEB_V5.5_RUNBOOK.md`): release PR #112, two migrations and three functions live; the cleanup accepts only Web Release v5.5 |

| Suite | Result |
|---|---|
| Ruleset v4.4 regression | 64 / 64 |
| Ruleset v5 engine (`tests/ruleset-v5.0-candidate.test.js`) | 144 / 144 |
| Browser scripts (`tests/web-league-mode.test.js`) | 390 / 390 (16 new) |
| Edge Function logic (`tests/web-functions.test.mjs`) | 280 / 280 (26 new) |
| **Web v5.5 database (new, `tests/web-v5.5-db.test.py`)** | **75 / 75** |
| Every earlier database suite | all PASS |

Tests changed on purpose: labels that named Web v5.4 as current.
