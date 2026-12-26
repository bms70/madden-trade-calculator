# V5_WEB_V5.1_SPEC: Web v5.1

**Web Release v5.1 · Ruleset v5.0 (unchanged) · Ruleset v4.4 (shadow).** A minor release: features on the existing structure. No change to values, verdicts or the trade snapshot's fields; `web_release` becomes `v5.1`. **Status: released 2026-11-29** (#89 build, #90 release; the cleanup accepts only v5.1 pages; `V5_WEB_V5.1_RUNBOOK.md`). Decisions Q49–Q54 below.

Scope chosen 2026-11-29: items 1–5 and 8 of the post-v5.0 list. Bigger text on phones isn't needed (the mobile text is fine). Filling the starter role from the depth chart is tabled for research (Future enhancements in `V5_OPEN_QUESTIONS.md`).

## 1. Automatic draft rollover

> **Turned off 2026-12-26** (`20261226190000_manual_draft_rollover_and_pick_number.sql`). A real export showed 223 rostered players already carrying the current draft year as their `rookieYear`: Madden labels this season's rookies with next year. The signal would have come true at the start of the new league year, before the draft. The commissioner selects **Draft complete** instead. The code stays behind `leagues.auto_draft_rollover` (default false) until an offseason export shows a reliable signal.

Today the commissioner selects **Draft complete**, which retires the current draft's picks, moves the current draft year forward and creates the picks three years out (`commissioner_draft_complete`). The first complete export after it refits the contract curve (`maybe_refit_contract_curve`). `draft_rollover_due()` (Web v3.0) is the hook for doing this automatically, but its test (the export's season has reached the draft year) turns true at the start of the new league year, **before** the draft.

- **Signal (Q49, agreed):** the draft has happened when a complete export shows at least **100 rostered players whose `rookieYear` is the current draft year** (a full draft adds 224). Snallabot's roster export carries `rookieYear` and `draftRound`; import history starts storing `rookie_year` (and `draft_round`) in `player_history`. The season test stays as a first check.
- **Action (Q50, agreed):** the same steps as Draft complete, audited as `DRAFT_COMPLETED` with the actor **Automatic (export)** and the export that triggered it. The curve refit follows as today. The **Draft complete** button stays, for a league without exports or a missed signal.
- **Where it runs:** with the other lazy checks (`league_lookup`, `league_contract_curve` and the Commissioner and Owner screens), so no scheduler is needed. It runs at most once per draft year (the expected-year check in `commissioner_draft_complete` already prevents a double rollover).
- **Commissioner notice:** the Draft picks panel shows "Draft 2028 completed automatically from the export of [date]".

## 2. Stale-export alert

Snallabot's auto update has missed league advances before. The receiver can't know the league advanced, so the alert is time-based.

- **Commissioner tab and Owner league list:** a warning when the newest complete export is older than the threshold, or when the newest export is incomplete, with the step to send a manual export from Snallabot.
- **Threshold (Q51):** the league advances about every couple of days, but it varies, so the default is **72 hours**, a per-league setting (`export_stale_hours`) the owner can change in Owner → Manage without a migration. The warning is a reminder to check, not an error.
- **Members:** the League context panel already says when its records come from the newest rather than the current export; no new member warning.

## 3. Shadow tally in Owner mode

The Owner league list gains each league's tally from the commissioner's calls: **v5.0 right / v4.4 right / neither**, plus **waiting for a call** (human-vs-CPU disagreements with no call on the current revision). Same rules as the Commissioner Shadow panel's tally (two-human trades and stale calls don't count). Read-only (Q54, agreed).

## 4. Draft picks for members

In League mode, once both teams are chosen, a read-only **Draft picks** list shows each chosen team's owned picks for the three draft years, as "2029 2nd · own" / "2029 2nd · via KC". It comes from the pick choices the page already loads (`league_pick_choices`). The full table stays commissioner only (Q52, agreed).

## 5. Where a pick came from, in Trade History

Each traded pick in Trade History (and the Commissioner queue) shows its original team, e.g. **2029 2nd (KC)**, from the stored `pick_id`. Trades logged before pick tracking show the pick as today. `league_trade_history` returns the label; the stored snapshot is unchanged.

## 8. Feedback on, plus league feedback

- **Turn Feedback on** when v5.1 goes live (Owner → Feedback switch; no deploy).
- **League feedback (Q53, agreed):** in League mode the form asks who it's for: **The site** (owner) or **This league's commissioner**. League feedback appears in a new **Feedback** panel on the Commissioner tab for that league (mark seen / done, with a note), and in the owner's inbox. Practice mode can only send site feedback. Same limits as today (5 a day per browser).

## Backend

One migration, `20261130010000_web_v5_1.sql`:
- `player_history.rookie_year`, `player_history.draft_round`; the import fills them (old rows stay null).
- `draft_rollover_due()` uses the rookie signal; `maybe_draft_rollover(league)`; audit actor `SYSTEM`.
- `owner_web_leagues` gains the tally and the stale flag; a `league_export_status` read for the Commissioner tab; `leagues.export_stale_hours` (default 72) and its Owner → Manage setting.
- `league_trade_history` gains pick labels.
- `feedback.audience` (`SITE` / `LEAGUE`); `commissioner_feedback` and `commissioner_feedback_mark`.
- `SUPPORTED_RELEASES`: `v5.1` with `v5.0` / `v4.4`; `v5.0` dropped in the cleanup after launch.

Functions to deploy: `accept-trade` and `review-trade` (release pair), every `commissioner-*` function (`_shared/commissioner-handlers.ts` changed), the new `commissioner-feedback`, and `owner`. `snallabot-import` is unchanged: the rookie fields are read by the database's history build.

**As built (2026-11-29):** `commissioner_draft_complete` is reused (audited as `SYSTEM`, with `automatic`, the export and the rookie count); the curve refits from the triggering export; the Commissioner Draft picks list returns `lastRollover` and `exportStatus` (no separate read); the Web v5.0 `owner_web_action` is kept as `web_v50_owner_action` and the new one handles `SET_STALE_HOURS` and the audience-aware `FEEDBACK_LIST`; league feedback has its own commissioner status and note (`league_status`, `league_note`), separate from the owner's. Tests: `tests/web-v5.1-db.test.py` (51).

## Build order (on `release/web-v5.1`; built in one session, 2026-11-29)

1. **Rollover and stale export:** migration parts, import fields, commissioner notice and warning, Owner stale flag. DB and function tests.
2. **Picks and history:** member Draft picks list, pick labels in Trade History and the queue.
3. **Owner tally and league feedback:** Owner list tally, feedback audience, Commissioner Feedback panel.
4. **Release:** docs (How to Use, release notes, validation, runbook), wiki, cache tags `?v=5.1.0`.

Launch as before: migration and functions first, then the release PR, then the cleanup PR.

## Decisions (2026-11-29)

| # | Question | Decision |
|---|---|---|
| 49 | What tells us the draft has happened? | **100+ rostered players whose rookie year is the current draft year**, in a complete export |
| 50 | Roll over automatically, or ask the commissioner to confirm? | **Automatically**, audited, with a notice; the button stays for a missed signal |
| 51 | How old can the newest export get before the warning? | The league advances **about every couple of days, but it varies**: **72 hours** by default, changeable per league in Owner → Manage |
| 52 | Members' Draft picks: the two chosen teams, or every team? | **The two chosen teams**; the full table stays commissioner only |
| 53 | League feedback: members choose site or commissioner? Does the owner also see league feedback? | **Members choose; the owner sees everything**, the commissioner only their league's |
| 54 | Owner tally: counts only, or also "waiting for a call"? | **Both**, so a backlog of uncalled disagreements is visible |
