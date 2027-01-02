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

## Update, 2027-01-02: previous-ruleset comparison and automatic Mark current

Recorded on `feature/previous-ruleset-and-auto-current`. Still Web v5.5 and Ruleset v5.3.

| Gate | Result |
|---|---|
| Ruleset unchanged | **PASS**: `valuation.js` is untouched. `valuation-v5.js` changes only the shadow result's list of what drove a difference |
| Stored trades unchanged | **PASS**: the migration, applied twice, leaves every trade row the same |
| Automated suites | Ruleset v4.4 64 / 64, v5 engine 144 / 144, browser 402 / 402 (9 new), Edge Functions 281 / 281, **new database suite 41 / 41** (`tests/previous-ruleset-auto-current-db.test.py`), every earlier database suite PASS |
| Browser check | **PASS**, 32 / 32 (the v5.5 run again) and 7 / 7 new: old comparisons recomputed, the free-agent warning, phone size; no page errors |

Tests changed on purpose: the ones that expected a comparison with, or a switch back to, v4.4, and marking a complete export by hand.

## Update, 2027-01-02: exports sent more than once, and the draft year on an open page

Recorded on `fix/draft-year-and-export-counts`. Still Web v5.5 and Ruleset v5.3; both engines are untouched.

| Gate | Result |
|---|---|
| Exports sent once | **PASS**: the picker, counts and roster moves are the same before and after |
| Nothing deleted | **PASS**: every player row is kept; readers take the newest one |
| Automated suites | Ruleset v4.4 64 / 64, v5 engine 144 / 144, browser 406 / 406 (4 new), Edge Functions 281 / 281, **new database suite 13 / 13** (`tests/latest-player-rows-db.test.py`), every earlier database suite PASS |
