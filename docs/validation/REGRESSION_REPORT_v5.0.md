# Regression Report — Ruleset v5.0

Recorded 2026-11-29 on `release/web-v5.0`. Engine: `valuation-v5.js` (`VERSION = 'v5.0'`, values unchanged from `v5.0-candidate.1`).

## Results

| Check | Result |
|---|---|
| Every number in `V5_PHASE7_PROPOSAL.md` (pick table, tier averages, durability table, aging starts, contract examples Fulton ×1.12, Oliver ×1.08, Watson ×1.06, Jackson ×1.07, posture sizes, verdict rules) | **PASS** |
| The five logged trades (#12, #15, #16, #18, #19): v4.4 and v5.0 adjusted values to 0.01, every asset in the proposal's detail table, verdicts and paths (#12 QUESTIONABLE 0.5%, #15 QUESTIONABLE SF favored 2.2%, #16 FAIR, #18 FAIR like-for-like swap, #19 FAIR) | **PASS** |
| The same trades with each player's injury rating from the export (#15 QUESTIONABLE 1.7%, #19 QUESTIONABLE 3.3%; the known disagreement) | **PASS** |
| Every change switched off = `valuation.js` (v4.4) exactly: values, totals, verdict, distance, mode, tier, favored side and Suggested Correction text, on the 16 parity scenarios and 500 seeded random trades | **PASS** |
| Reference player (WR 85, 25, Star, $8M, 3 years): v5.0 50.38; injury 80: 47.90; v4.4 51.58 | **PASS** |
| `valuation.js` byte-identical to `ruleset-v4.4-baseline` | **PASS** |

Suite: `node tests/ruleset-v5.0-candidate.test.js` — 89 / 89.

## What the parity result means

Because the engine reproduces v4.4 exactly with all seven changes off, any difference between v5.0 and v4.4 on a trade comes from one of the seven changes, and the Shadow panel's "what drove it" (switching each change off in turn) names them.
