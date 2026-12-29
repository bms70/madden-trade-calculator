# Validation — Web Release v5.4 / Ruleset v5.3 (+ Ruleset v4.4 in shadow)

Recorded 2026-12-28 (America/Chicago) on `release/web-v5.4`.

| Gate | Result |
|---|---|
| Ruleset v4.4 unchanged | **PASS**: `valuation.js` identical to `ruleset-v4.4-baseline`; the v5 engine with every switch off matches it on the 16 parity scenarios and 500 random trades |
| Rulesets v5.2, v5.1 and v5.0 still available | **PASS**: with their newer switches off, the worked trades give their earlier values and verdicts |
| Engine against the tested prototype | **PASS**: the same FAIR or not-FAIR result on 40,132 random offers for 1.01 to 1.10 |
| Logged trades | **PASS**: all 26 keep the verdict and distance Ruleset v5.2 gives them |
| Automated suites | **PASS** (below) |
| Browser check | **PASS** (Chrome, no backend; desktop and phone sizes): verdict, Primary Read, Suggested Correction and the new Rules card; no page errors |
| Launch | **Done 2026-12-28** (`V5_WEB_V5.4_RUNBOOK.md`): release PR #110, migration and four functions live; the cleanup accepts only Web Release v5.4 |

| Suite | Result |
|---|---|
| Ruleset v4.4 regression | 64 / 64 |
| Ruleset v5 engine (`tests/ruleset-v5.0-candidate.test.js`) | 144 / 144 (24 new) |
| Browser scripts (`tests/web-league-mode.test.js`) | 374 / 374 (4 new) |
| Edge Function logic (`tests/web-functions.test.mjs`) | 254 / 254 (3 new) |
| **Web v5.4 database (new, `tests/web-v5.4-db.test.py`)** | **30 / 30** |
| Every earlier database suite | all PASS |

**Not covered by real trades:** no standing league trade involves 1.01 to 1.15.

Tests changed on purpose: labels and defaults that named v5.2 or Web v5.3 as current.
