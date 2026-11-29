# V5_OPEN_QUESTIONS

Running log of v5.0 planning questions. Questions the commissioner skipped get a stated assumption under "Assumed" until they're confirmed. Answered questions keep their answer and date.

Last updated: 2026-11-28.

## Open

| # | Question | Blocks | Doc |
|---|---|---|---|
| 36 | Web v4.1 has a DB and snapshot change, which the numbering rule makes a major release. Keep **v4.1** as an exception (v5.0 is reserved)? Recommended: yes | Web v4.1 release | `V5_WEB_V4.1_SPEC.md` |
| 37 | Run and store the v5 shadow on **human-vs-human** trades too? Recommended: yes, hidden by default in the Shadow list, not counted for Gate D | Shadow mode | `V5_WEB_V4.1_SPEC.md` |
| 38 | **Backfill** shadow results for trades logged before v4.1? Recommended: yes, with Recompute in the Shadow panel | Shadow mode | `V5_WEB_V4.1_SPEC.md` |
| 39 | After a commissioner **correction**, recompute the shadow? Recommended: yes, and clear any call (old result kept in the audit log) | Shadow mode | `V5_WEB_V4.1_SPEC.md` |
| 40 | Show the **injury rating** field to members? Recommended: yes, League mode only, optional, filled by the picker | Player picker | `V5_WEB_V4.1_SPEC.md` |
| 41 | Which players can the **picker** list? Recommended: roster, IR and practice squad, each tagged | Player picker | `V5_WEB_V4.1_SPEC.md` |
| 42 | **Curve refit** at the moment of Draft complete, or on the first export after it? Recommended: the first export after it (rookies included) | Contract curve | `V5_WEB_V4.1_SPEC.md` |
| 43 | What counts as a **disagreement** in the Shadow list? Recommended: a different verdict, or a distance change of 2%+; plus an "All trades" toggle | Shadow mode | `V5_WEB_V4.1_SPEC.md` |

## Future enhancements (not scheduled)

| # | Enhancement | Notes |
|---|---|---|
| — | **League feedback for commissioners** (future idea, 2026-11-28): feedback about the league itself that the league's commissioner can see, separate from site feedback (owner only) | Not in v5.0 |
| — | **Morale** (future idea, 2026-11-27): a 0–99 morale field entered by hand, as a small value factor for players in the last year or two of their contract (unhappy players are likelier to leave). Neutral point and curve shape undecided | Not in v5.0 |
| 34 | **Per-pick values for 2nd and 3rd rounds:** smooth values for each pick (2.01 ... 3.32), like the 1st round, instead of Early / Mid / Late | **In Ruleset v5.0** (2026-11-27 scope). Web v3.1 records the actual pick number, so the ledger can show whether the three-tier values hold up. Needs a Ruleset change and regression |
| 33 | **Draft-pick ownership screen** | **Built in Web v3.0** (2026-11-27, reversing the 2026-11-24 deferral). All 7 rounds × 3 draft years; picks move on submit and move back on reversal; members choose **Whose pick** from the giving team's picks; the full table is commissioner only; **Draft complete** by the commissioner (automatic rollover possible later); `owner_replay_pick_trades` for trades logged before tracking. Spec: `V5_WEB_V3.0_SPEC.md` |
| 32 | **"Gives" layout:** each box shows what that team **gives**, with headings **USER TEAM** (left) and **CPU TEAM** (right), or the team names in League mode. The league found "receives" confusing | **Planned for Web v5.0** (decided 2026-11-23). Display only: the page maps each box to the engine's opposite side, so valuation, the snapshot and stored trades are unchanged. Update How to Use, the wiki and the Excel workbook to match |
| 31 | **Site-owner screen** on the website: create, rename and archive leagues, set commissioner passwords, fix teams | Needs its own sign-in, stronger than a league password, because it controls every league. Most useful once there are several leagues. Until then: the owner toolkit's SQL commands |

## Assumed (confirm or change)

| # | Question | Assumption |
|---|---|---|
| 8 | Trades per season | **10–30**, until known |
| 13 | Can CPU posture lower demands? | **No, raise only**, never below v4.4 |
| — | Long snapper value in v5.0 | **0.50** (same as K/P) |
| — | Posture strength scales with the record? | **Yes.** A lopsided record counts fully, a middling one barely |
| 22 | How do pre-league trades look after the v2.0 migration? | Active trades become **Reviewed**, v1.4.0 Admin-deleted trades **Reversed** (keeping the deletion reason), all marked pre-league. Built this way in `owner_move_pre_league_history` |
| 23 | Offseason stages for the league calendar | **Re-signing, Free agency, Draft**, then preseason weeks 1–3; check against an offseason export |
| 24 | Standings `stageIndex` values | **0 = preseason, 1 = regular season** (1 confirmed); offseason values from an offseason export |
| 29 | Snallabot connection: store raw exports only, or also normalize rosters now? | **Raw only** plus a health check per export; normalize in Web v3.0 from the stored bodies |

## Answered

| Question | Answer |
|---|---|
| **Ruleset v5.0 scope?** (2026-11-27) | **6 changes:** posture, long snapper, per-pick 2nd/3rd values, durability, position-specific aging, cap efficiency (`V5_RULESET_V5.0_WORKLIST.md`). **Development trajectory dropped:** v4.4 already rewards youth |
| **Player picker (Q35)?** (2026-11-28) | **Yes, in Web v4.1** with shadow mode: fills every field from the export (including injury rating); every field stays editable; hand-edited fields are flagged |
| **Ruleset v5.0 values?** (2026-11-28) | Agreed in [`V5_PHASE7_PROPOSAL.md`](V5_PHASE7_PROPOSAL.md): posture (+4π% / −1.5π%), LS ×0.50, picks (1.32 = 56, 2.01–2.32 = 47–31, 3.01–3.32 = 18–13, 4th–7th 8/5/3/1), durability (88+ none → ×0.92 at 75), aging by position (+1 year for 80+), contract S-curve (true rookies vs 1+, ×1.10 ± 5%, last year 11/16, overpay ≤ ¼ of length bonus, refit at Draft complete), verdict rule (same-position swap within 5%; 1.5-point tolerance) |
| **Calibration and human-to-human trades?** (2026-11-28) | **Left out:** calibration uses human-vs-CPU trades only. Posture protection for human teams applies only against CPU teams; the FYI warnings stay everywhere |
| **Owner mode?** (2026-11-28) | **In Web v5.0:** new league setup, running leagues, repairs, oversight, feedback inbox. **Sign in with GitHub** (owner's user ID only), stays signed in until sign-out or 30 days unused, typed confirmation for risky actions (`V5_RULESET_V5.0_WORKLIST.md`) |
| **Feedback?** (2026-11-28) | **In Web v5.0**, owner-only, built but shown as **"Coming soon"** until turned on |
| **Aging by position?** (2026-11-27) | **Position only** (no speed). Decline starts: HB 28 · WR / CB / S / LB / EDGE 30 · OL / TE / DT 31 · **QB 31** · **K / P / LS 33** |
| **How are v5.0 values set?** (2026-11-27) | **Judgment first, checked by shadow mode**; Phase 6 confirms or adjusts where the evidence allows |
| **When does v5.0 take over?** (2026-11-27) | **As soon as it passes the gates**, mid-season if need be |
| **Posture FYI rules?** (2026-11-27) | **Web v4.0:** win % bands (Win-now .600+, Rebuilding .400 or below); strength full at .250 from .500, times the timing weight; warnings for human teams selling while winning or buying while rebuilding; records from the current export, editable; posture saved with each submission. FYI choices only; v5.0 sets effect sizes from the stored evidence |
| **League activity actions?** (2026-11-27) | View, **mark handled** with a note, and **link a trade's player**, all audited (Web v4.0) |
| **How are draft picks entered?** (2026-11-27) | **Web v3.1:** Timing → Round → **Pick number 1–32** for the current draft (the actual pick, as Madden shows it), or **Projected Early / Mid / Late** for future picks (1st round also Unknown; rounds 4–7 round only). Current-draft 2nd/3rd map to Early 1–10, Mid 11–21, Late 22–32 (v4.4 values, no rules change). Rejected: setting slots from standings (Snallabot's standings don't include Madden's tie-breakers) |
| Madden version / platform | Madden 27, cross-play |
| Third-party league site? | None before this work; NeonSportz ruled out |
| Has the Companion Rosters export failed for the league? | Yes |
| One league or several? | One now, possibly several later. Build for either |
| Keep the practice calculator? | Yes |
| Do trades involve CPU teams? | Usually |
| Is manual entry acceptable? | Yes, with a commissioner audit. Imports are still wanted for convenience |
| Does any relay option require recreating the Madden franchise? | No |
| Does the league use Discord? | Yes |
| Does Snallabot work for Madden 27? | Yes (solo-league test): export URLs with auto update, no CSV |
| What URL path do Snallabot exports use? | `/<secret>/<platform>/<leagueId>/<route>`. The test league showed platform `pc`. No auth header |
| Must calculator fields stay editable with imports? | Yes. Imports only pre-fill, and edits are marked for the audit |
| Does trade posture apply to human teams too? | Yes: a warning plus a very small protective effect. CPU teams get the firmer rule |
| Information first, or a v5.0 rule? | FYI only until Ruleset v5.0, which is the full implementation |
| Do trades after the in-season deadline matter? | Not really |
| **Adopt Snallabot?** | **Yes.** It sends to our Supabase receiver, with Companion as a backup |
| **Offseason posture?** | Last season's record at full strength after the season, **fading to zero by preseason week 3** |
| **Member sign-in?** | **None.** Access is by league name: type the league name and trades are stored in that league |
| League name or name plus a code? | **Plain league name**, accepting that it can be guessed; the audit gate protects history |
| **Unfair verdicts?** | **Allow submission and flag them** for the commissioner |
| **Ramp shape?** | **Squared curve** from week 4 to full effect at week 9 |
| **Long snappers?** | **Give LS a position value in Ruleset v5.0**; hidden from pickers until then |
| **Interim web numbering?** | **Major (v2.0 / v3.0 / v4.0)** = database, snapshot-contract or new-mode change. **Minor (vX.1…)** = features on the existing structure. Fixes = maintenance. The finish line is Web v5.0 + Ruleset v5.0 |
| **Admin password?** | **A commissioner password per league**, replacing the shared Admin password when league mode ships (Web v2.0) |
| **Audit timing?** | **Log now, review after.** Trades are logged immediately as Unreviewed; the commissioner marks them Reviewed, corrects them, or reverses them |
| **Who approves human-to-human trades?** | **The commissioner alone** |
| **Who can create leagues?** | **Only the site owner**, who also sets each commissioner password |
| **v5 branching model?** | **Approved** (2026-11-21): `v5/phase-*`, `release/web-v*`, `feature/*`, `fix/*`, `v5/ruleset-v5.0`; the v5 candidate is its own engine file |
| **Baseline tag?** | **Yes:** `ruleset-v4.4-baseline` on `a0703dd` |
| **Source of the week and stage?** (Q18) | **Manual field, pre-filled from standings:** `calendarYear`, `stageIndex`, current week = `weekIndex + 1` (capture, 2026-11-21) |
| **Do free agents matter?** | **No.** Free agents can't be traded; they're out of v5 scope. The receiver keeps the raw body but doesn't map it (2026-11-21) |
| **Main-league capture?** | Done 2026-11-21: platform `pc`, league `5481323`, all routes confirmed, 40 requests for a current-week export |
| **Should practice mode stop logging trades?** (Q25) | **Yes** (2026-11-21). Only league trades are logged from Web v2.0; existing history moves into the main league as pre-league |
| **Team editing on screen?** (Q26) | **Web v2.1** (2026-11-21). **Built in v2.1:** Commissioner → Teams (human / CPU, owner label) |
| **Commissioner login throttling?** (Q27) | **Yes:** refused for 15 minutes after 5 wrong passwords per league (2026-11-21) |
| **Main league name and password?** (Q28) | **Name decided** (2026-11-21). It's kept out of this public repo, because knowing the name is what gives access. It's recorded in the site owner's private project notes. **The site owner sets the commissioner password** at release step 2 |
| **Do the Snallabot connection before league mode?** | **Yes** (2026-11-21): a backend-only receiver first (`V5_SNALLABOT_CONNECTION.md`), then back to Phase 2 |
| **Snallabot connection live?** | **Yes** (2026-11-22): first main-league export complete, 44 requests, 7.06 MB, all 32 rosters, 2027 week 5. R21 resolved |
| **Site-owner screen?** (Q31) | **Not now; kept as a future enhancement** (2026-11-22). The SQL commands are fine for now (`V5_OWNER_TOOLKIT.md`). See Future enhancements |
| **Offseason fade shape?** (Q19) | **Stage by stage** (re-signing → free agency → draft → preseason weeks 1, 2, 3), along the **in-season squared curve in reverse**: it holds strong early and drops faster near the end (2026-11-22) |
| **Posture effect sizes?** (Q20) | **No starting values: set in Phase 6 calibration** from league history. Human teams stay a very small protective effect; CPU teams raise-only (2026-11-22) |
| **Draft-pick ownership screen?** (Q33) | **Built in Web v3.0** (2026-11-27), with snapshot review. Spec: `V5_WEB_V3.0_SPEC.md` |
| **Import history before the picker?** | **Yes** (2026-11-24): every export is normalized into `player_history` / `team_history` now (about 40 player fields, every export kept with latest per week, no game stats); the picker and pre-fill wait (`V5_IMPORT_HISTORY.md`). Live and backfilled 2026-11-24 |
| **Retention and auto update?** (Q30) | **Keep full bodies for the newest 5 snapshots** (decided 2026-11-22; a per-league setting, `import_keep_full_snapshots`, changeable without a migration). Snallabot auto update turned on 2026-11-22; its frequency is still unknown and will be read from the snapshot rows. Revisit (for example, also keep one snapshot per week in full) only if exports turn out to be very frequent |
