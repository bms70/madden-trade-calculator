# V5_OPEN_QUESTIONS

Running log of v5.0 planning questions. Questions the commissioner skipped get a stated assumption under "Assumed" until they're confirmed. Answered questions keep their answer and date.

Last updated: 2027-01-02 (automatic Mark current and the comparison with the previous ruleset answered and built; Q68 answered; Q66 and Q67 answered; Q55–Q57, Q60–Q62, Q64 and Q65 answered; Q58 and Q59 tabled with the pick values; Q63 open; enhancements 31–34 and league feedback moved to Answered, all built).

## Open

| # | Question | Blocks | Doc |
|---|---|---|---|
| 63 | Offseason fade: Q19 says posture steps down at each stage (re-signing, free agency, draft, preseason). Rulesets v5.0 and v5.1 keep it at full strength through every offseason stage and fade it only in preseason. Keep that, or step it down from re-signing on? Changing it is a ruleset change | Needs the real `stageIndex` values (#24) from the first offseason exports | `docs/rules/CANONICAL_RULESET_v5.0.md` |

## Future enhancements (not scheduled)

| # | Enhancement | Notes |
|---|---|---|
| — | **Draft pick values from rookie results** (tabled 2026-12-26): move pick values toward what each rookie class turns out to be worth, `current + classes ÷ (classes + 4) × (curve − current)`. Rookie-draft classes only, never the 54-round fantasy draft. Written and tested; it needed a guard against piling up late picks on CPU teams | **Ask again in the offseason after the 2028 season:** Q58, is LEAGUE-BREAKING right on trade #19 under the new values; Q59, is the late-pick guard OK |
| — | **Automatic draft rollover signal:** redesign it from a real offseason export (for example, 100+ rookies not seen in any earlier season's export), then decide whether to turn it back on | Off since 2026-12-26 (Q57) |
| — | **Morale** (future idea, 2026-11-27; tabled 2026-11-29): a 0–99 morale field entered by hand, as a small value factor for players in the last year or two of their contract (unhappy players are likelier to leave). The export has no morale field (`confRating` tracks OVR; `desiredSalary` / `desiredLength` appear only for expiring players), so it would be typed. Proposed 2026-11-29: no effect at 70+ or blank; below 70 a squared penalty up to −5% in the last year (half with 2 years left); never counts on players a CPU team gives up; entries flagged for the commissioner; next ruleset, in shadow first. **Tabled:** the commissioner wants to compare with how morale works in the game first | Not scheduled |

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
| **Keep comparing with v4.4? (Q71)** (2027-01-02) | **No: compare with the previous ruleset.** A trade on the latest ruleset is compared with the one it replaced (v5.3 with v5.2), an older trade with the latest. Owner mode's rollback goes to the previous ruleset too. Replaces the 2026-11-29 decision to keep v4.4 in shadow permanently; v4.4 stays for correcting its own trades |
| **Mark exports current automatically?** (2027-01-02) | **Yes, built.** As soon as a complete export's rosters and records are stored; never back to an earlier season, stage or week; once per export, so a commissioner's own choice stands until the next one. If only the free agents are missing it's marked, with a warning |
| **League rules (Q68)?** (2026-12-29) | **Per-league settings, not hard-coded** (Web v5.5). User team vs CPU team: FAIR allowed; QUESTIONABLE allowed when it favors the CPU team, a league vote when it favors the user team; UNFAIR or worse not allowed either way. Two user teams: always allowed. Offensive and defensive captains can't be traded; one who re-signs stays locked, and one who leaves isn't replaced. Only the commissioner or site owner can log a blocked trade, with a reason. No limit on 1st-round picks. No ruleset change |
| **What should moving up to a top pick cost? (Q67)** (2026-12-28) | **More the closer it gets to 1.01,** with picks carrying it: 1.60x for 1.01 down to 1.15x for 1.10, easing to the ordinary rules at 1.16. Ruleset v5.3, Web v5.4 (`docs/rules/CANONICAL_RULESET_v5.3.md`) |
| **Future picks: Early, Mid or Late? (Q66)** (2026-12-28) | **None of them: one value per round,** the average of its 32 picks (1st 79.6, 2nd 38.5, 3rd 15.4 before timing), with the same discount for next year and two years away. Ruleset v5.2, Web v5.3. Rejected: keeping Unknown's 83.9 with no ruleset change |
| **Show the current export on the calculator page?** (2026-12-28) | **Yes, built.** One line under the league name in League mode. Page only |
| **Quantity for quality below the cornerstone line? (Q65)** (2026-12-26) | **Require both roles, and flag the pile for the commissioner.** With roles blank, four 76 OVR players were FAIR for an 87 OVR Star WR; set honestly, backups come out UNFAIR or LEAGUE-BREAKING. No ruleset change. The export has no depth chart, so the commissioner checks the roles. If the **Check these roles** flag keeps coming up, consider a stronger package discount in the next ruleset |
| **Contract curve refit method? (Q64)** (2026-12-26) | **Match the original.** The refit after Draft complete, and Owner mode's Compare and Refit, use roster and injured-reserve players and the sample standard deviation, as the week 9 curve did (`20261226220000_contract_curve_refit_method.sql`). On the week 20 export the old method would have moved player values by 0.05% on average and about 1% at most (groups under 10 players not measured) |
| **Per-pick 2nd and 3rd values? (Q34)** | **Live in Ruleset v5.0** (2026-11-29): 2.01–2.32 = 47–31, 3.01–3.32 = 18–13 |
| **"Gives" layout? (Q32)** | **Live in Web v5.0** (2026-11-29). Each box shows what that team gives. Display only; stored trades are unchanged |
| **League feedback for commissioners?** | **Live in Web v5.1** (2026-11-29, Q53). Members choose the site or their commissioner |
| **Last season's record in the offseason? (Q62)** (2026-12-26) | **Yes, build it.** In the offseason and preseason, posture uses each team's last regular-season record from `team_history`, so a reset to 0-0 doesn't turn every team into Bubble (`20261226210000_offseason_posture_record.sql`) |
| **Ruleset v5.1: cornerstones? (Q60, Q61)** (2026-12-26) | **Fade by position:** HB full through 26, gone at 29; CB, WR, TE, S, EDGE 27 / 30; OT, DT, IOL, LB 28 / 31; QB 29 / 32. HBs move toward the OT ages from 90 to 95 OVR. Dev trait × age bands not smoothed. Live in Web v5.2; recheck the ages after the first full offseason of exports |
| **Automatic draft rollover this offseason? (Q57)** (2026-12-26) | **Off; the commissioner selects Draft complete.** Madden labels this season's rookies with next year, so the automatic signal would have fired before the draft. Draft pick numbers are now stored too (`20261226190000_manual_draft_rollover_and_pick_number.sql`) |
| **Trading expiring players after the season? (Q55)** (2026-12-26) | **Not possible** (confirmed by the commissioner 2026-12-26): Madden locks trading when the offseason starts and reopens it at free agency, after expiring players have re-signed or left. No calculator change |
| **Is trade #20 real? (Q56)** (2026-12-26) | **Yes**, a real trade that was also used as a test. It stands |
| **Starter role from the export?** (2026-11-29) | **Dropped.** Snallabot's export has no depth chart (checked all 40 routes and 133 player fields). A depth chart rebuilt from OVR by position was proposed and declined. Roles stay typed |
| **Web v5.1 decisions (Q49–Q54)?** (2026-11-29) | **Draft rollover:** automatic when 100+ rostered players have the current draft year as their rookie year, audited with a notice; the Draft complete button stays. **Stale export:** the league advances about every couple of days, but it varies, so the warning comes after **72 hours** (changeable per league). **Members' Draft picks:** the two chosen teams only. **League feedback:** members choose site or commissioner; the owner sees everything. **Owner tally:** counts plus "waiting for a call" (`V5_WEB_V5.1_SPEC.md`) |
| **Web v5.1 scope?** (2026-11-29) | **Automatic draft rollover, stale-export alert, Owner shadow tally, members' Draft picks, pick origin in Trade History, Feedback on plus league feedback** (`V5_WEB_V5.1_SPEC.md`). Bigger phone text not needed (mobile text is fine). Depth-chart starter role tabled for research |
| **Web v5.0 launched?** (2026-11-29) | **Yes.** Ruleset v5.0 official, v4.4 in shadow, Owner mode live (owner entry set, sign-ups off), feedback switched off. Only v5.0 pages are accepted (#82) |
| **Ship v5.0 now? (Q44–Q48)** (2026-11-29) | **Yes, in full, with a safety net** instead of waiting for Gate D. v4.4 runs in shadow **permanently** (whichever ruleset isn't official). Rollback is an **Owner mode toggle per league** (no deploy). A correction to a trade logged under v4.4 is **judged by v4.4** (its own ruleset). The **Excel workbook is retired** (`V5_WEB_V5.0_SPEC.md`) |
| **Durability in shadow mode?** (2026-11-29) | **Keep as proposed** (88+ none → ×0.92 at 75). The worked examples had no injury ratings; with the export's ratings, trade #19 (Maddox, 81) moves from FAIR to QUESTIONABLE, a known disagreement for shadow mode to judge (`V5_PHASE7_PROPOSAL.md`, Caveats) |
| **Web v4.5 decisions (Q36–Q43)?** (2026-11-28) | **Named Web v4.5** (not v4.1). Shadow runs and is stored on human-vs-human trades too (hidden by default, not counted for Gate D). Older trades get shadow results with **Recompute**. A correction recomputes the shadow and clears the call. The **injury rating** field is shown in League mode (optional). The picker lists **roster, IR and practice squad**. The contract curve refits on the **first export after Draft complete**. The Shadow list shows **different verdicts or a 2%+ distance change** by default, with an All trades toggle (`V5_WEB_V4.5_SPEC.md`) |
| **Ruleset v5.0 scope?** (2026-11-27) | **6 changes:** posture, long snapper, per-pick 2nd/3rd values, durability, position-specific aging, cap efficiency (`V5_RULESET_V5.0_WORKLIST.md`). **Development trajectory dropped:** v4.4 already rewards youth |
| **Player picker (Q35)?** (2026-11-28) | **Yes, in Web v4.5** (named v4.1 until Q36) with shadow mode: fills every field from the export (including injury rating); every field stays editable; hand-edited fields are flagged |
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
| **Site-owner screen?** (Q31) | **Live in Web v5.0** (2026-11-29) as **Owner mode**, with Sign in with GitHub. The SQL commands stay as a fallback (`V5_OWNER_TOOLKIT.md`) |
| **Offseason fade shape?** (Q19) | **Stage by stage** (re-signing → free agency → draft → preseason weeks 1, 2, 3), along the **in-season squared curve in reverse**: it holds strong early and drops faster near the end (2026-11-22) |
| **Posture effect sizes?** (Q20) | **No starting values: set in Phase 6 calibration** from league history. Human teams stay a very small protective effect; CPU teams raise-only (2026-11-22) |
| **Draft-pick ownership screen?** (Q33) | **Built in Web v3.0** (2026-11-27), with snapshot review. All 7 rounds × 3 draft years; picks move on submit and move back on reversal; the full table is commissioner only; `owner_replay_pick_trades` for trades logged before tracking. Spec: `V5_WEB_V3.0_SPEC.md` |
| **Import history before the picker?** | **Yes** (2026-11-24): every export is normalized into `player_history` / `team_history` now (about 40 player fields, every export kept with latest per week, no game stats); the picker and pre-fill wait (`V5_IMPORT_HISTORY.md`). Live and backfilled 2026-11-24 |
| **Retention and auto update?** (Q30) | **Keep full bodies for the newest 5 snapshots** (decided 2026-11-22; a per-league setting, `import_keep_full_snapshots`, changeable without a migration). Snallabot auto update turned on 2026-11-22; its frequency is still unknown and will be read from the snapshot rows. Revisit (for example, also keep one snapshot per week in full) only if exports turn out to be very frequent |
