# Madden League Trade Calculator — Web Release v5.3

**Ruleset:** **v5.2** (official), with Ruleset v4.4 running beside it in shadow
**Release theme:** one value per round for future draft picks
**Ruleset impact:** one change, to future 1sts, 2nds and 3rds only. Spec: `docs/rules/CANONICAL_RULESET_v5.2.md`.

## What's new for members

Nobody knows where a future pick will land, so you no longer choose Early, Mid, Late or Unknown. For a pick next year or two years away, choose the **timing** and the **round**. It's worth the average of its round:

| Future pick | Next year | Two years away |
|---|---|---|
| 1st | 67.6 | 57.5 |
| 2nd | 32.7 | 27.8 |
| 3rd | 13.1 | 11.1 |

- Rounds 4 to 7 and current-draft picks are unchanged. A current pick still uses its exact number.
- Trade History names a future pick by its round, for example *2nd (2029, KC's pick)*. Older trades keep their Early, Mid or Late.
- How to Use and the Rules tab are updated.

## For commissioners and the site owner

- Every league on Ruleset v5.1 moves to v5.2 (in the audit log as a ruleset change by the system). A league switched back to v4.4 stays on v4.4, and still asks where a future pick is Projected.
- Trades keep the ruleset they were submitted under. Correcting an older trade still offers Projected.
- Owner mode switches a league between v5.2 and v4.4.
- The Shadow panel names **future pick values** when they drove a difference.

## Compatibility

- `accept-trade` and `review-trade` take Web Release v5.3 with Ruleset v5.2 (v5.1, v5.0 and v4.4 for corrections and switched-back leagues). Web v5.2 pages are no longer accepted (cleanup after the launch): a page left open from before the update says "Unsupported Web Release version"; reload and submit again.
