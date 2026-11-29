# Validation — Web Release v4.5 / Ruleset v4.4 (+ Ruleset v5.0 candidate in shadow)

Recorded 2026-11-29 (America/Chicago) on `release/web-v4.5`.

| Gate | Result |
|---|---|
| Valuation unchanged | **PASS**: `valuation.js` byte-identical to `ruleset-v4.4-baseline` |
| Automated suites | **PASS** (below) |
| Headless browser check | **PASS** (stubbed backend). The picker lists the giving team's players (IR tagged, long snapper left out), fills a player, and marks an edited OVR. Trade #12 submitted shows FAIR to the member and sends a QUESTIONABLE v5.0 shadow (0.5% outside, drivers: picks, contract). The Shadow panel shows the disagreement, the call and the Gate D tally. No new page errors (one pre-existing console error appears only when a test script fires `change` on a field and then moves focus; not seen in normal use) |
| Contract curve method | **PENDING**: runbook step 5 (`owner_contract_curve_check` against the week 9 export) |
| Launch and live check | **PENDING**: release owner (`V5_WEB_V4.5_RUNBOOK.md`) |

| Suite | Result |
|---|---|
| Ruleset v4.4 regression | 64 / 64 |
| **Ruleset v5.0 candidate (new, `tests/ruleset-v5.0-candidate.test.js`)** | **87 / 87** |
| Browser scripts (`tests/web-league-mode.test.js`) | 233 / 233 |
| Edge Function logic (`tests/web-functions.test.mjs`) | 179 / 179 |
| **Shadow, curve and picker database (new, `tests/web-v4.5-db.test.py`)** | **74 / 74** |
| v4.0 activity, v3.0 picks, v2.1 teams, v2.0 league, owner toolkit, Snallabot, import history, ledger, team IDs, free agents | 37, 64, 23, 67, 54, 40 + 28, 45, 53, 22, 22: all PASS |

What the new checks establish:
- **Engine:** every number in the Phase 7 proposal; the five worked trades to 0.01 with their verdicts; with all seven changes off, identical to v4.4 on 16 scenarios and 500 random trades.
- **Shadow:** built at submission with drivers; dropped (never blocking) if malformed; calls tied to the revision, stale after a correction; recompute stores the result it replaced in the audit log; the Shadow list filters and tallies.
- **Curve:** seeded unchanged; the fit recovers known offsets and spreads; the automatic refit happens once, on the first complete export after Draft complete; owner check and refit.
- **Picker:** the roster read (statuses, free agents left out, current export); fills and edited marks; the snapshot carries `injury` and `source`; picked players link in the ledger (kept by ledger refresh, relinked on a correction, refused for another league's player).
- **Access:** commissioner and owner functions are refused to the browser; the curve and roster reads are open to members.
