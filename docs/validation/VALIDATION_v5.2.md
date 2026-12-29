# Validation — Web Release v5.2 / Ruleset v5.1 (+ Ruleset v4.4 in shadow)

Recorded 2026-12-26 (America/Chicago) on `release/web-v5.2`.

| Gate | Result |
|---|---|
| Ruleset v4.4 unchanged | **PASS**: `valuation.js` identical to `ruleset-v4.4-baseline`; the v5 engine with every switch off matches it on the 16 parity scenarios and 500 random trades |
| Ruleset v5.0 still available | **PASS**: with the `cornerstone` switch off, the worked trades give their v5.0 values and verdicts |
| Automated suites | **PASS** (below) |
| Browser check | **PASS** (Chrome, no backend): page loads without errors, header, verdict and the new Rules card |
| Launch | **Done 2026-12-26** (`V5_WEB_V5.2_RUNBOOK.md`): release PR #95, migration and four functions live; this cleanup accepts only Web Release v5.2 |

| Suite | Result |
|---|---|
| Ruleset v4.4 regression | 64 / 64 |
| Ruleset v5 engine (`tests/ruleset-v5.0-candidate.test.js`) | 106 / 106 (17 new) |
| Browser scripts (`tests/web-league-mode.test.js`) | 365 / 365 (2 new, then 5 with the 2026-12-26 posture fix, then 32 with Fair Trades and required roles: every lesson's verdicts come from the live engine, then 2 for the player card staying open, then 10 for the picker's own list) |
| Edge Function logic (`tests/web-functions.test.mjs`) | 249 / 249 (4 new, then 1 at the cleanup). 248 since the 2026-12-26 repo cleanup, which removed the check on the retired Admin code |
| **Web v5.2 database (new, `tests/web-v5.2-db.test.py`)** | **24 / 24** |
| Offseason records (`tests/offseason-posture-db.test.py`, 2026-12-26 posture fix) | 16 / 16 |
| Contract curve refit method (`tests/contract-curve-refit-db.test.py`, 2026-12-26 fix) | 20 / 20 |
| Large free-agent lists (`tests/import-speed-db.test.py`, 2026-12-28 fix) | 10 / 10 |
| Mark current when complete (`tests/mark-current-db.test.py`, 2026-12-28 fix) | 13 / 13 |
| Every earlier database suite | all PASS |

**On league data (season 2027, week 20 export):**
- The nine standing trades get the same values and verdicts under v5.0 and v5.1 (none includes a cornerstone).
- 45 of 2,059 rostered players change, all upward (+3% to +25%), aged 27 to 31; 40 are on CPU teams.
- The 15 age-26 cornerstones, same OVR, against today: at 27 −35% → −19%; 28 −40% → −29%; 29 −44% → −39%; 30 −52% → −51% (v5.0 → v5.1).

Tests changed on purpose: labels and defaults that named v5.0 or Web v5.1 as current. With required roles (2026-12-26), the submission tests now set both roles.

Fair Trades and required roles were also checked in Chrome on desktop and phone sizes, light and dark: all four lessons, a lesson fixed by hand, SET ROLES, and switching to League mid-lesson.
