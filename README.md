# Madden League Trade Calculator

A web calculator for building and judging Player and Draft Pick trades in a Madden franchise league. League mode logs each league's trades for commissioner review. Practice mode is open to anyone.

**Web Release:** v5.5  
**Ruleset:** v5.3 (compared with v5.2 in shadow)  
**Site:** https://bms70.github.io/madden-trade-calculator/  
**Guide:** [Using the Calculator](https://github.com/bms70/madden-trade-calculator/wiki/Using-the-Calculator) on the wiki

Trading is difficult on purpose. The calculator teaches members to build fair trades, and stops a pile of lesser assets from buying a great one.

---

## Releases

| Web Release | Ruleset | Released | What changed |
|---|---|---|---|
| **v5.5** | **v5.3** | 2026-12-29 | League rules: which verdicts a league allows, league votes and team captains; full team names |
| v5.4 | v5.3 | 2026-12-28 | Moving up to a top pick costs more the closer it gets to 1.01 |
| v5.3 | v5.2 | 2026-12-28 | One value per round for future draft picks |
| v5.2 | v5.1 | 2026-12-26 | Cornerstones fade out by position over two years; Fair Trades tab; both roles required |
| v5.1 | v5.0 | 2026-11-29 | Stale-export warnings, members' draft picks, whose pick it was, league feedback, Owner shadow tally |
| v5.0 | v5.0 | 2026-11-29 | Ruleset v5.0 official with v4.4 in shadow, "gives" layout, Owner mode |
| v4.5 | v4.4 | 2026-11-29 | Player picker, optional injury rating, shadow mode |
| v4.0 | v4.4 | 2026-11-27 | League context (win-now / rebuilding) and League activity |
| v3.1 | v4.4 | 2026-11-27 | Draft picks entered by timing, round and pick number |
| v3.0 | v4.4 | 2026-11-27 | Draft-pick ownership and export review |
| v2.1 | v4.4 | 2026-11-24 | Commissioner team editing |
| v2.0 | v4.4 | 2026-11-22 | League mode and commissioner review |
| v1.5.0 | v4.4 | 2026-11-21 | Ruleset v4.4 and the Fairness Score |
| v1.4.0 | v4.2 | 2026-11-20 | Saved trades and Trade History |

Notes for each release are in `docs/releases/`, and test results are in `docs/validation/`. Older releases are in `archive/`.

Changes made since v5.5 (the version number stays the same):

- Each trade is compared with the ruleset before the latest (v5.2 now) instead of v4.4, and Owner mode switches a league back to that one.
- A complete export becomes current by itself, with a warning if its free agents are missing. **Mark current** is for going back to an earlier one.
- An export sent more than once counts each player once, on the team he's on now.
- A page left open through **Draft complete** picks up the new draft year.
- Draft picks show as round and overall number (**Round 2 Pick 33**).

Changes made between v5.2 and v5.3:

- The automatic draft rollover from v5.1 is switched off. The commissioner selects **Draft complete**.
- Last season's record counts in the offseason and preseason.
- The **Fair Trades** tab teaches how to build a fair trade, with four made-up trades to fix.
- Every player needs both roles before there's a verdict.
- **Pick a player** has its own list. Search by name, position or OVR.
- League mode shows which export the rosters come from, and a complete export can be marked current right away.

---

## Using It

**Practice** is the default. Try any trade; nothing is logged. New to this? Start with the **Fair Trades** tab.

**League mode:**

1. Type the league's name and select **Enter**. The name is the access: there are no member accounts.
2. Choose **Your team** and the **Other team**.
3. Build the trade. Each box shows what that team **gives**. **Pick a player** fills a player from the league's latest export, and every field stays editable. Set each player's current and projected role yourself; there's no verdict until every player has both.
4. Select **Submit to league** and enter your name.

Trades are logged right away as **Unreviewed**. A trade that isn't FAIR can still be submitted, and it's flagged for the commissioner, unless the league has its own rules. **Trade History** shows the league's active trades with their review status.

The calculator takes up to six assets a side and shows each asset's value, both package totals, the verdict, a Fairness Score, a suggested correction and eight Trade Intelligence reads.

### League Rules

A league can turn on its own trade rules. They never change a value or the verdict; they decide whether the trade is allowed. Both are off until the commissioner turns them on.

- **Verdict rule** (user team vs CPU team): FAIR is allowed. QUESTIONABLE is allowed when it favors the CPU team, and needs a league vote when it favors the user team. UNFAIR and LEAGUE-BREAKING can't be submitted. Trades between two user teams are always allowed.
- **Captain rule:** each user team's offensive and defensive captains can't be traded. A captain who re-signs is still a captain, and one who leaves isn't replaced.

### Commissioner

Each league has its own commissioner password. A session lasts 30 minutes, and 5 wrong passwords lock sign-in for 15 minutes. The Commissioner tab has:

- **Review queue** and **All trades:** mark a trade reviewed, correct it, or reverse it with a reason. Flags point out what to check, including three or more players marked as starters for the same new team. Nothing is erased; every version of a trade is kept.
- **Teams**, **Draft picks** and **Exports:** who's human, who owns each pick, and which Snallabot export is current. A complete export becomes current by itself. After each draft, select **Draft complete**, then send a new export.
- **League rules:** turn each rule on or off and set the captains. Votes are held outside the site: mark the trade **Vote passed**, or reverse it. While signed in, the commissioner can log a blocked trade with a reason.
- **League activity**, **Shadow** and **Feedback:** unlogged roster moves, trades where the ruleset before or after it would give a different answer, and what members sent.
- **Audit log:** every action, newest first.

### Site Owner

The site owner signs in with GitHub from the **Site owner** link at the bottom of the page. **Owner mode** creates and manages leagues, switches a league back to the ruleset before the latest and forward again, manages the contract curve, and opens any league's Commissioner area. Setup: `docs/roadmap/v5/V5_OWNER_MODE_SETUP.md`. SQL fallback: `docs/roadmap/v5/V5_OWNER_TOOLKIT.md`.

---

## Rulesets

Web Releases and Rulesets are versioned separately. A Web Release can change the site without changing how trades are valued.

| Ruleset | Specification | Role now |
|---|---|---|
| **v5.3** | `docs/rules/CANONICAL_RULESET_v5.3.md` | Official. v5.2 plus one change: the price of moving up to 1.01 to 1.15 |
| v5.2 | `docs/rules/CANONICAL_RULESET_v5.2.md` | v5.1 plus one change: one value per round for future picks. Compared with every v5.3 trade in shadow; any league can be switched back to it without a deploy. Judges corrections to trades logged under it |
| v5.1 | `docs/rules/CANONICAL_RULESET_v5.1.md` | v5.0 plus one change: cornerstone ages by position. Still judges corrections to trades logged under it |
| v5.0 | `docs/rules/CANONICAL_RULESET_v5.0.md` | The base of v5.1 to v5.3, and still judges corrections to trades logged under it |
| v4.4 | `docs/rules/CANONICAL_RULESET_v4.4.md` | Judges corrections to trades logged under it |

Each trade keeps the ruleset it was submitted under, and its stored evaluation is never recalculated. Rulesets v4.0 to v4.2 are in `archive/`. The Excel workbook is retired; the v4.4 workbook in `reference/` was the last one.

**Changing a ruleset:** a new constant, threshold or comparison needs a Ruleset revision, a specification, regression tests and updated docs. If the site and the specification disagree, that's a bug in the site, not an unwritten rule change.

---

## Repository

| Path | What it holds |
|---|---|
| `index.html`, `styles.css`, `theme.js` | The page, its styling, and light and dark mode |
| `favicon.svg`, `apple-touch-icon.png` | The browser tab and Home Screen icons |
| `ruleset.js` | Picks the league's official engine |
| `valuation-v5.js` | Ruleset v5.3 engine; its switches also give v5.2, v5.1 and v5.0 |
| `valuation.js` | Ruleset v4.4 engine. Frozen at the tag `ruleset-v4.4-baseline`; never edit it |
| `calculator-ui.js` | The calculator and the saved trade snapshot |
| `league-mode.js` | Practice / League switch, teams, player picker, submission, league rules, and the shadow result |
| `fair-trades.js` | The Fair Trades lessons and **Try it** |
| `trade-history.js`, `commissioner.js`, `owner.js`, `feedback.js` | The other tabs and the feedback form |
| `storage.js`, `supabase-config.js` | Calls to the backend, and its public settings |
| `supabase/migrations/` | Database tables and functions, in order |
| `supabase/functions/` | `accept-trade`, `review-trade`, `commissioner-*`, `owner`, `snallabot-import`, and shared code in `_shared/` |
| `tests/` | Engine, page, function and database tests |
| `docs/rules/` | Ruleset specifications and the v4.4 references |
| `docs/releases/`, `docs/validation/` | Release notes and test records |
| `docs/roadmap/` | Plans, specs, runbooks and the open-questions log |
| `reference/` | The last Excel workbook (Ruleset v4.4) |
| `archive/` | Earlier rulesets, release records and roadmaps |

The browser can't read the league tables directly. It calls database functions that take the league's name, and writes go through Edge Functions that check the request.

---

## Development

`main` publishes to GitHub Pages, so every change goes through a branch and a pull request.

**Tests** (from the repo root):

```bash
node tests/ruleset-v4.4.test.js
node tests/ruleset-v5.0-candidate.test.js
node tests/web-league-mode.test.js
node --experimental-strip-types tests/web-functions.test.mjs
node --experimental-strip-types tests/snallabot-import-logic.test.mjs
```

The `tests/*.test.py` files test the database. Run them against a scratch Postgres server, never the live project. Expected results are in `docs/validation/VALIDATION_v5.5.md`.

**Backend** (Windows PowerShell):

```powershell
npx.cmd supabase db push --remote
npx.cmd supabase functions deploy <name> --no-verify-jwt
```

**Release order:** database, then functions, then the merge. `accept-trade` has to accept the new Web Release before the page starts sending it. Each release has a runbook in `docs/roadmap/v5/`.

**Version numbers:** a major Web Release (v4.0, v5.0) changes the database, the saved trade format or adds a new mode. A minor one (v5.1 to v5.5) builds on what's there. Fixes don't get a new number.

---

## Documentation

- **Members:** the [wiki](https://github.com/bms70/madden-trade-calculator/wiki), and the How to Use and Rules tabs on the site.
- **How trades are valued:** `docs/rules/`. The wiki explains the rules but doesn't replace them.
- **What's next:** `docs/roadmap/v5/V5_OPEN_QUESTIONS.md`.

Never commit a league's name, passwords, gamertags or import secrets. The league's name is what lets members in.
