# Madden League Trade Calculator — Web Release v5.5

**Ruleset:** v5.3 (official, unchanged), with Ruleset v4.4 running beside it in shadow
**Release theme:** a league can set its own trade rules
**Ruleset impact:** none. No value, threshold or verdict changes.

## What's new for members

If your commissioner turns on **league rules**, the page says whether a trade is allowed before you submit it.

**Verdict rule**, for a trade between a user team and a CPU team:

| Verdict | Favors the CPU team | Favors the user team |
|---|---|---|
| FAIR | Allowed | Allowed |
| QUESTIONABLE | Allowed (you're overpaying) | Needs league vote |
| UNFAIR or LEAGUE-BREAKING | Not allowed | Not allowed |

Trades between two user teams are always allowed.

**Captain rule:** each user team has an offensive and a defensive captain, and neither can be traded to anyone. **Pick a player** marks them. A captain who re-signs is still a captain. If he leaves, nobody replaces him.

A trade that needs a vote can be submitted. Trade History shows **Waiting for league vote** until the commissioner records the result.

**Full team names:** Jaguars, Giants, 49ers and six others no longer show Madden's shorthand (Jags, G-Men, Niners).

## For commissioners and the site owner

- **Commissioner → League rules** turns each rule on or off and sets the captains, with one **Save captains** button for every team. Both start off, so nothing changes until then.
- A captain can't be swapped for someone else. **Fix a mistake** needs a reason and goes in the audit log.
- In the review queue, a trade waiting for a vote has **Vote passed** and **Vote failed: reverse**.
- While signed in, you can log a blocked trade from the Calculator tab with a reason. The audit log keeps it, and Trade History shows **Allowed by commissioner**.
- A correction is checked again. One that now needs a vote waits for one; one that breaks a rule is saved as the commissioner's call.
- Trades logged before the rules were turned on aren't checked.

## Compatibility

- `accept-trade` and `review-trade` take Web Release v5.5. Web v5.4 pages are no longer accepted (cleanup after the launch): a page left open from before the update says "Unsupported Web Release version"; reload and submit again.

## Updates since release

- **Browser tab icon** (2026-12-29): the site has its own icon in the browser tab, and on the Home Screen when saved from a phone. Page only.
- **Pick names** (2027-01-01): a current-draft pick shows its round and its number in the whole draft, so the first pick of round 2 is **Round 2 Pick 33** instead of Pick 2.01. Calculator, Trade History, Commissioner, Fair Trades, How to Use and Rules. Display only: values, saved trades and the database are unchanged. Page only.
