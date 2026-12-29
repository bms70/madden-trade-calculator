# Madden League Trade Calculator — Web Release v5.4

**Ruleset:** **v5.3** (official), with Ruleset v4.4 running beside it in shadow
**Release theme:** moving up to a top pick costs what it should
**Ruleset impact:** one change, to trades where a human team moves up to 1.01 to 1.15. Spec: `docs/rules/CANONICAL_RULESET_v5.3.md`.

## What's new for members

The closer to 1.01, the more it costs to move up:

| Pick you want | Price |
|---|---|
| 1.01 | 1.60x its value, and always well above your own 1st |
| 1.02–1.03 | 1.50x |
| 1.04–1.05 | 1.35x |
| 1.06–1.07 | 1.25x |
| 1.08–1.10 | 1.15x |
| 1.11–1.15 | Eases down to the normal rules at 1.16 |

For 1.01 to 1.10:

- **Picks** count in full, and so do **stars** (a cornerstone still in his prime).
- **Other players** count for a little less, and less again as they get older than 25. Together they cover at most half of the extra cost.
- **1.01 to 1.03** also need a second 1st-round pick, unless you're giving up a star.
- **Elite players** (a 95+ cornerstone worth at least as much as the pick) are the exception: the normal player rules apply.
- You can pay up to 20% over the price and still be FAIR.

Player and pick values don't change, and neither do trades for 1.16 or later. The **Rules** tab has a new **Moving Up to a Top Pick** card.

## For commissioners and the site owner

- Every league on Ruleset v5.2 moves to v5.3 (in the audit log as a ruleset change by the system). A league switched back to v4.4 stays on v4.4.
- Trades keep the ruleset they were submitted under, corrections included.
- A CPU team moving up is judged by the rules as before.
- The Shadow panel names **top-pick price** when it drove a difference.
- Owner mode switches a league between v5.3 and v4.4.

## Compatibility

- `accept-trade` and `review-trade` take Web Release v5.4 with Ruleset v5.3 (v5.2, v5.1, v5.0 and v4.4 for corrections and switched-back leagues), and the new evaluation path `TOP_PICK`. Web v5.3 pages are no longer accepted (cleanup after the launch): a page left open from before the update says "Unsupported Web Release version"; reload and submit again.
