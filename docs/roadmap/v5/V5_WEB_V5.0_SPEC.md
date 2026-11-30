# V5_WEB_V5.0_SPEC: Web v5.0 + Ruleset v5.0

**Web Release v5.0 · Ruleset v5.0 (official) · Ruleset v4.4 (shadow, permanently).** Phase 9. **Released 2026-11-29** (#76–#81; cleanup #82 accepts only v5.0 pages). Decided 2026-11-29: ship v5.0 in full now, with v4.4 kept as a safety net (option 1), instead of waiting for Gate D. Rules and values: [`V5_PHASE7_PROPOSAL.md`](V5_PHASE7_PROPOSAL.md) and the decisions since (durability kept as proposed, 2026-11-29).

## Decisions (2026-11-29)

| # | Question | Decision |
|---|---|---|
| 44 | Ship v5.0 before Gate D? | **Yes, with a safety net.** Ruleset v5.0 becomes official; v4.4 keeps running in shadow on every trade, so a wrong v5.0 call shows in the Shadow list |
| 45 | How long does the previous ruleset run in shadow? | **Permanently.** Whichever ruleset isn't official runs in shadow; every future ruleset is compared with the one before it |
| 46 | How do we switch back if v5.0 is wrong? | **Owner mode toggle, per league, no deploy.** The page loads both engines and asks the database which one is official for the league |
| 47 | A correction to a trade logged under v4.4, after the switch? | **Judged by the ruleset it was submitted under** (v4.4), with the other ruleset in shadow. A correction fixes the mistake without the verdict moving for unrelated reasons |
| 48 | The Excel workbook? | **Retired.** The v4.4 workbook is the last one; the website is the calculator from v5.0 |

Gate D is replaced by the permanent shadow: calls keep being made on disagreements, and the tally shows whether the official ruleset is holding up.

## 1. Ruleset v5.0 official, v4.4 in shadow

- **Two engines, one page.** `valuation.js` (v4.4, frozen, byte-identical to `ruleset-v4.4-baseline`) and `valuation-v5.js` (becomes **v5.0**: `VERSION = 'v5.0'`, values unchanged from the candidate) both load. A small adapter gives the calculator one interface, with the league's **official ruleset** choosing which engine members see.
- **Official ruleset per league:** `leagues.official_ruleset` (`v5.0` by default at release; `v4.4` after a rollback). `league_lookup` returns it. Practice mode uses v5.0.
- **Shadow:** each League submission stores the official result in the trade (as today) and the other ruleset's result in `trades.shadow`, now with a `ruleset` field. The Shadow panel compares official with shadow, whichever they are, and the calls read *v5.0 right / v4.4 right / neither*.
- **Corrections (Q47):** a correction is judged by the trade's own `ruleset_version`; the other ruleset runs in shadow. Trades logged under v4.4 stay v4.4; their correction screen says so.
- **Snapshot contract:** `web_release: "v5.0"`, `ruleset_version` = the league's official ruleset (`v5.0`, or `v4.4` after a rollback). `accept-trade` accepts **v5.0 / v5.0** and **v5.0 / v4.4**, and the database refuses a submission whose ruleset isn't the league's official one. Corrections accept their trade's ruleset.
- **Member-facing changes:**
  - **League context** stops saying "information only": in a human-vs-CPU trade, a Win-now CPU team's starters cost more, and a warned human team's receipts count a little less (the Phase 7 sizes). Between two humans it stays information only.
  - New values show (picks, contracts, aging, durability, LS). The injury rating counts.
  - Long snappers appear in the picker and the position list.
- **Records:** `CANONICAL_RULESET_v5.0.md` (from the candidate reference), `REGRESSION_REPORT_v5.0.md` (the five worked trades, the parity proof, the edge cases), v4.4 documents archived as the previous ruleset.

## 2. Layout ("gives", bigger desktop, starters)

- **"Gives" layout (Q32):** each box shows what that team **gives**. League mode headings: the team names; Practice mode: **USER TEAM** / **CPU TEAM**. Display only: the page maps each box to the engine's opposite side, so values, the snapshot and stored trades are unchanged. Trade History and the Commissioner area follow the same wording.
- **Bigger desktop layout** (approved mockup, 2026-11-28): desktop only, mobile unchanged. Labels 13–14px, names and inputs 16px, totals 34px, verdict 26px; page width 1,400px; same structure.
- **Starter definition** (2026-11-28): a "Who counts as a starter" note by the role fields and in How to Use (QB1, RB1, FB1, WR1, WR2, TE1, LT1, LG1, C1, RG1, RT1, LEDG1, REDG1, DT1, DT2, WILL1, MIKE1, SAM1, CB1, CB2, FS1, SS1, K1, P1, LS1; everyone else is a backup).

## 3. Owner mode

As in [`V5_RULESET_V5.0_WORKLIST.md`](V5_RULESET_V5.0_WORKLIST.md) (Owner mode, decided 2026-11-28), plus:
- **Official ruleset toggle** per league (Q46), typed league-name confirmation, audited `RULESET_CHANGED`.
- **Commissioner access everywhere:** signed in as owner, the Commissioner tab opens in every league with no password (decided 2026-11-29); actions audited as the site owner.
- **Contract curve:** see the current fit, refit from an export (the shape too).
- **Sign in with GitHub:** limited to the owner's GitHub user ID, checked by the database on every owner action; 30 days without use signs out; **Sign out everywhere**. Needs a GitHub OAuth app (owner steps in the runbook: GitHub → Settings → Developer settings → OAuth Apps, then the client ID and secret in Supabase → Authentication → Providers → GitHub). Supabase sign-ups stay off.
- Groups: new league setup, running leagues, repairs, oversight (audit log across leagues), feedback inbox.

## 4. Feedback (built, switched off)

A **Feedback** button on the calculator shows **"Coming soon"** and can't be used until the owner turns it on. Built per the worklist: type, message, optional name, optional "include this trade"; owner-only inbox.

## 5. Docs and wiki

How to Use, wiki (Ruleset Overview for v5.0, Using the Calculator, Releases, a Web Release v5.0 page, Glossary), release notes, validation, runbook, README. The Excel workbook is marked retired (README and wiki).

## Build order (separate sessions, on `release/web-v5.0`)

1. **Rulesets:** v5.0 official, dual engine and adapter, per-league official ruleset, generalized shadow, corrections by trade ruleset, posture wording, canonical doc and regression report. **Done 2026-11-29:** `ruleset.js` (adapter; v4.4 functions kept, `totals`/`verdict` point at the official engine), the engine's default curve for Practice mode, migration `20261129030000_web_v5_rulesets.sql` (`leagues.official_ruleset`, `league_lookup`, a submission must match the official ruleset, a correction must keep the trade's ruleset (checked on the new revision), `owner_set_official_ruleset` (SQL until Owner mode), Shadow list with each trade's ruleset), release pairs v5.0 / v5.0 and v5.0 / v4.4 (v4.5 / v4.4 until the cleanup), `CANONICAL_RULESET_v5.0.md`, `REGRESSION_REPORT_v5.0.md`.
2. **Layout:** "gives" layout, bigger desktop, starter definition, How to Use. **Done 2026-11-29:** each box shows what a team gives (team A's box on the left holds side B; each score is the value of what that team gives); Trade History, the review queue and the Shadow table follow ("Given by"); desktop sizes from 701px wide (page 1,400px, labels 13px, names and inputs 16px, totals 34px, verdict 26px), phones unchanged; "Who counts as a starter?" on every player card and a How to Use card; How to Use updated for v5.0 (blank cap hit and years left, injury rating, picks 2–3, League Context, like-for-like swap); Primary Read text for a like-for-like swap (it had none). No change to values, the snapshot or stored trades.
3. **Owner mode, part 1:** GitHub sign-in and owner session, Commissioner access in every league, ruleset toggle, league list. **Done 2026-11-29:** migration `20261129040000_web_v5_owner_mode.sql` (`site_owner` set from the SQL Editor with `owner_set_github_user`; `owner_sessions` keeps only token hashes, 30 days without use, sign out / everywhere; `owner_web_leagues`, `owner_web_set_official_ruleset` (typed name, `RULESET_CHANGED`), `owner_web_open_commissioner` (`COMMISSIONER_OPENED_BY_OWNER`, once per 30 minutes); commissioner actions in an owner-opened session are recorded as `SITE_OWNER`), the `owner` function (checks the GitHub sign-in through Supabase Auth, removes non-owner accounts), commissioner tokens with an owner flag ("Site owner" reserved), `owner.js` and the Owner tab (shown after sign-in; **Site owner** link in the footer). Setup steps: [`V5_OWNER_MODE_SETUP.md`](V5_OWNER_MODE_SETUP.md).
4. **Owner mode, part 2 and release:** setup wizard, repairs, oversight, contract curve, feedback (switched off), docs, wiki, runbook. **Owner mode part 2 and feedback done 2026-11-29:** migration `20261129050000_web_v5_owner_mode_2.sql` (`owner_web_action` reusing the SQL owner commands: New league setup, Manage (rename, commissioner password, import secret with the Snallabot URL shown once, archive / reactivate, load teams, draft picks), repairs, contract curve (every fit, compare, refit with the shape held or fitted too: `fit_contract_curve_shape`), audit log across leagues, feedback inbox and switch; typed league name for the risky ones; every league gets the seed curve when created), `feedback.js` and the Feedback button ("Coming soon" until switched on; `site_flags`, `submit_feedback`, 5 a day per browser). **Docs and release done 2026-11-29:** the Rules tab is the Ruleset v5.0 member guide (first-round values from the v5.0 engine); `RELEASE_NOTES_v5.0.md`, `VALIDATION_v5.0.md`, `V5_WEB_V5.0_RUNBOOK.md`; README; cache tags `?v=5.0.0`; wiki (Home, Releases, Ruleset Overview, Glossary, Using the Calculator, Ruleset v5.0 Roadmap, new Web Release v5.0). The workbook is retired. After launch: the cleanup that drops v4.5 from `SUPPORTED_RELEASES`.

Launch once at the end, as with v4.5: migrations and functions first, then the release PR.
