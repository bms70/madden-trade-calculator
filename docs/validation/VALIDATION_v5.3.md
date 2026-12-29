# Validation — Web Release v5.3 / Ruleset v5.2 (+ Ruleset v4.4 in shadow)

Recorded 2026-12-28 (America/Chicago) on `release/web-v5.3`.

| Gate | Result |
|---|---|
| Ruleset v4.4 unchanged | **PASS**: `valuation.js` identical to `ruleset-v4.4-baseline`; the v5 engine with every switch off matches it on the 16 parity scenarios and 500 random trades |
| Rulesets v5.1 and v5.0 still available | **PASS**: with `futurePicks` off (and `cornerstone` for v5.0), the worked trades give their earlier values and verdicts |
| Automated suites | **PASS** (below) |
| Browser check | **PASS** (Chrome, no backend; desktop and phone sizes): a future 1st asks for timing and round only and shows 67.6 / 57.5; no page errors |
| Launch | **Done 2026-12-28** (`V5_WEB_V5.3_RUNBOOK.md`): release PR #108, migration and four functions live; the cleanup accepts only Web Release v5.3 |

| Suite | Result |
|---|---|
| Ruleset v4.4 regression | 64 / 64 |
| Ruleset v5 engine (`tests/ruleset-v5.0-candidate.test.js`) | 120 / 120 (14 new) |
| Browser scripts (`tests/web-league-mode.test.js`) | 370 / 370 (5 new) |
| Edge Function logic (`tests/web-functions.test.mjs`) | 251 / 251 (3 new) |
| **Web v5.3 database (new, `tests/web-v5.3-db.test.py`)** | **28 / 28** |
| Every earlier database suite | all PASS |

**On logged trades:** among the standing trades, only #12 used a future 1st, 2nd or 3rd (a Late 3rd, two years away). It is QUESTIONABLE under v5.1 and v5.2 alike (default contract curve, no posture).

Tests changed on purpose: labels and defaults that named v5.1 or Web v5.2 as current, and the future-pick values. The older pick-entry checks now run under Ruleset v5.1, where Projected is still offered.
