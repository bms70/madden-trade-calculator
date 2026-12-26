# Validation — Web Release v4.5 / Ruleset v4.4 (+ Ruleset v5.0 candidate in shadow)

Recorded 2026-11-29 (America/Chicago) on `release/web-v4.5`.

| Gate | Result |
|---|---|
| Valuation unchanged | **PASS**: `valuation.js` byte-identical to `ruleset-v4.4-baseline` |
| Automated suites | **PASS** (below) |
| Headless browser check | **PASS** (stubbed backend). The picker lists the giving team's players (IR tagged, long snapper left out), fills a player, and marks an edited OVR. Trade #12 submitted shows FAIR to the member and sends a QUESTIONABLE v5.0 shadow (0.5% outside, drivers: picks, contract). The Shadow panel shows the disagreement, the call and the Gate D tally. No new page errors (one pre-existing console error appears only when a test script fires `change` on a field and then moves focus; not seen in normal use) |
| Contract curve method | **Checked 2026-12-26** against the week 9 export. With injured-reserve players included, all 30 group sizes match (1,698 players) and offsets match to 0.0001. Spreads come out slightly lower (at most 0.037, in a group of 7), because the refit uses the population standard deviation and the seed used the sample one. By default the refit also left out injured reserve (17 players). **Fixed 2026-12-26** (Q64, `20261226220000_contract_curve_refit_method.sql`): the refit now uses roster and injured-reserve players and the sample standard deviation, and that method gives back the seed (30 groups, 1,698 players, offsets and spreads within 0.0001) |
| Launch and live check | **Launched 2026-11-29** (GitHub Release `v4.5`). Closed 2026-12-26 from the live records: a trade was logged under v4.5, and shadow calls and recomputes were made |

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
