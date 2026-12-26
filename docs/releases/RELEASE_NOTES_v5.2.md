# Madden League Trade Calculator — Web Release v5.2

**Ruleset:** **v5.1** (official), with Ruleset v4.4 running beside it in shadow
**Release theme:** cornerstones fade out by position instead of losing everything at 27
**Ruleset impact:** one change, to cornerstones only. Spec: `docs/rules/CANONICAL_RULESET_v5.1.md`.

## What's new for members

A **cornerstone** is a Superstar or X-Factor rated 87 or higher. Until now, every cornerstone lost his bonus on his 27th birthday. Now it depends on his position, and it fades over two years:

| Position | Full through | Two-thirds | One-third | Gone at |
|---|---|---|---|---|
| HB | 26 | 27 | 28 | 29 |
| CB, WR, TE, S, EDGE | 27 | 28 | 29 | 30 |
| OT, DT, IOL, LB | 28 | 29 | 30 | 31 |
| QB | 29 | 30 | 31 | 32 |
| FB, K, P, LS | 26 | — | — | 27 |

- **Elite HBs** still rated above 90 keep more of it, up to the OT ages at 95 or higher.
- The extra return owed for giving up a cornerstone or an elite QB fades the same way.
- No player's value goes down. Stars aged 27 to 31 are worth up to 25% more than before.

The **Rules** tab has a new **Franchise Cornerstones** card.

## For commissioners and the site owner

- Every league on Ruleset v5.0 moves to v5.1 (in the audit log as a ruleset change by the system). A league switched back to v4.4 stays on v4.4.
- Trades keep the ruleset they were submitted under, corrections included.
- Owner mode switches a league between v5.1 and v4.4.
- The Shadow panel says **v5 right** instead of v5.0 right, and names **cornerstone age** when it drove a difference.

## Compatibility

- `accept-trade` and `review-trade` take Web Release v5.2 with Ruleset v5.1 (v5.0 and v4.4 for corrections and switched-back leagues). Web v5.1 pages are no longer accepted (cleanup after the launch): a page left open from before the update says "Unsupported Web Release version"; reload and submit again.
