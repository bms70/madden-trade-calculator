# V5_RULESET_V5.0_WORKLIST

The v5.0 work list: what goes into Ruleset v5.0 and Web v5.0, and the order. Decided 2026-11-27. v4.4 stays official until v5.0 passes Gates B–D.

## Decisions (2026-11-27)

| Decision | Answer |
|---|---|
| Scope | **6 value changes + 1 verdict change** in Ruleset v5.0 (the verdict change added 2026-11-28). Development trajectory was dropped (2026-11-27): v4.4 already rewards youth through dev trait × age, the early-career bonus and cornerstone scarcity. **Exact rules and values: [`V5_PHASE7_PROPOSAL.md`](V5_PHASE7_PROPOSAL.md)** |
| How values are set | **Judgment first, checked by shadow mode** (the sample is about 10–30 trades a season). Phase 6 confirms or adjusts where its evidence allows |
| When v5.0 takes over | **As soon as it passes the gates**, mid-season if need be |
| Human-to-human trades (2026-11-28) | **Left out of calibration**: if one human gets the better of another, that's part of the game. Calibration uses human-vs-CPU trades, judged by who controlled each team at the time |
| Posture between humans (2026-11-28) | Posture's protective effect for human teams applies **only in human-vs-CPU trades**; between two humans it adds nothing. The v4.0 FYI warnings stay in every trade (information only) |
| Owner mode (2026-11-28) | **In Web v5.0**, one big release with Ruleset v5.0 (see below) |

## Ruleset v5.0 changes

Starting values are proposed in Phase 7 and tuned in shadow mode. Guardrails: every input can be entered by hand, nothing loosens premium-asset protection, and combined formulas stay out of member-facing docs.

| # | Change | Approach | New input per player | Evidence (Phase 6) |
|---|---|---|---|---|
| 1 | **Trade posture** | CPU teams raise-only (a winning CPU team asks more for its starters); a small protective effect for human teams **in trades with a CPU team only**. Timing as in the v4.0 FYI: none in weeks 1–3, full by week 9, offseason fade by stage. Strength scales with the record | None (team record, from the export, editable) | Postures stored with every trade since v4.0 |
| 2 | **Long snapper** | Add LS at 0.50 (same as K and P) | None | — |
| 3 | **Per-pick 2nd and 3rd values** | A value for each pick 2.01–3.32, smooth like the 1st round, replacing Early / Mid / Late for current-draft picks | None (pick number, since v3.1) | Draft results by pick (offseason) |
| 4 | **Durability** | A small modifier from the injury rating (higher = more durable), never below a floor | Injury rating | Injury history in exports |
| 5 | **Position-specific aging** | Decline starts at a different age by position group instead of one curve for all. Starting ages: **HB 28 · WR / CB / S / LB / EDGE 30 · OL / TE / DT 31 · QB 31 · K / P / LS 33** (QB and K/P/LS set 2026-11-27; the rest are starting values for Phase 7). Decay rates set in Phase 7 | None (position only) | League-wide OVR by age and position (offseason) |
| 6 | **Cap efficiency** | A smooth curve of value against cap hit, relative to what a player of that OVR normally costs, replacing the five cap tiers (no cliffs; a bargain is rewarded, an overpay penalized) | None (cap hit already entered) | — |

## Work, in order

| Step | Phase | Release | Work | Status |
|---|---|---|---|---|
| 1 | 6, part 1 | — | Replay every logged trade under v4.4; look for gaps by position, premium status, pick timing, quantity-for-quality, corrections and posture. **Human-vs-CPU trades only.** SQL: `sql/v5-phase6-trade-export.sql` | **Done 2026-11-28:** five trades (#12, #15, #16, #18, #19), all reproduced exactly, all FAIR, no v4.4 errors; cap-tier cliff confirmed |
| 2 | 7 | docs | Proposal: exact rule and starting value for each change, worked examples, impact vs v4.4, shadow plan | **Done 2026-11-28:** [`V5_PHASE7_PROPOSAL.md`](V5_PHASE7_PROPOSAL.md) (Gate C) |
| 3 | 8 | **Web v4.5** | Shadow mode: the v5 candidate (its own engine file) runs next to v4.4 on every trade; members still see v4.4; the commissioner sees where v5 differs and why. **Player picker** in League mode fills every field from the export (including the new injury rating); hand-edited fields are flagged | **Next.** Spec agreed 2026-11-28: [`V5_WEB_V4.5_SPEC.md`](V5_WEB_V4.5_SPEC.md) (Q36–Q43 decided). Engine done 2026-11-29 (#69); shadow mode and the contract curve built on `release/web-v4.5` |
| 4 | 6, part 2 | — | League-wide calibration from player history (aging by position, durability, picks) | After the first offseason export |
| 5 | 8 | — | Tune from shadow results; league approval (Gate D) | — |
| 6 | 9 | **Web v5.0 + Ruleset v5.0** | v5 official; "gives" layout (Q32); **Owner mode** and **feedback** (below); `CANONICAL_RULESET_v5.0.md`, regression, How to Use, wiki, Excel workbook; `accept-trade` takes only v5.0 / v5.0; v4.4 archived. Owner mode can be built while the ruleset is in shadow mode | **Decided 2026-11-29: ship now**, with v4.4 kept in shadow permanently as the safety net (no Gate D wait); per-league rollback toggle; workbook retired. Spec: [`V5_WEB_V5.0_SPEC.md`](V5_WEB_V5.0_SPEC.md) |

## Owner mode (Web v5.0, decided 2026-11-28)

A site-owner area for running the site without SQL. Lays the groundwork for more leagues.

| Group | What |
|---|---|
| **1. New league setup** | Guided: create the league (name, Madden version) → commissioner password → Snallabot import secret, with the exact URL and settings to paste → first export (teams load from it) → turn on draft picks (starting draft year) |
| **2. Running leagues** | League list (status, last export and its health, trade count, commissioner sessions); rename, archive or reactivate; reset the commissioner password (and sign out its sessions); rotate the import secret; **open any league as commissioner** (audited). **Signed in as owner, the Commissioner tab opens in every league with no password** (decided 2026-11-29, instead of a master commissioner password); actions are audited as the owner |
| **3. Repairs** | Replay pick trades, rebuild import history, move pre-league history |
| **4. Oversight** | Audit log across every league, filterable |
| **Feedback inbox** | New / Seen / Done with a note; filter by league and type (see Feedback) |

Not duplicated: team control, moving a pick, linking a player and roster moves stay in the commissioner area.

**Sign-in and safety:**
- **Sign in with GitHub**, limited to the owner's GitHub **user ID** (fixed, survives a rename), checked by the database on every owner action. Anyone else is refused ("This account isn't the site owner"). New Supabase sign-ups off.
- **Stays signed in** on that browser until **Sign out** or **30 days without use**; **Sign out everywhere** for a lost device.
- Risky actions (replay, rebuild, archive, rotate a secret) need the **league name typed** to confirm. Every owner action is audited.
- Fallback if GitHub access is lost: SQL in the Supabase editor (today's owner commands), including changing the owner entry.

## Feedback (Web v5.0, decided 2026-11-28)

- A **Feedback** button on the calculator opens a short form: type (Bug / Idea / Other), message (about 1,000 characters), optional name. League, page version and time are added; the current trade only if "include this trade" is ticked. A per-browser limit and length cap; nothing public.
- **Only the site owner sees it** (Owner mode inbox).
- **Ships built but switched off:** the button shows **"Coming soon"** and can't be selected until the owner turns it on.

## Open

- **Next update (any release or hotfix):** a **"Last updated"** date and time under *Full guide & rules*, read automatically from the GitHub Pages publish time, shown in the visitor's local time.
- **Starter definition (2026-11-28, Web v5.0):** show who counts as a starter (QB1, RB1, FB1, WR1, WR2, TE1, LT1, LG1, C1, RG1, RT1, LEDG1, REDG1, DT1, DT2, WILL1, MIKE1, SAM1, CB1, CB2, FS1, SS1, K1, P1, LS1; everyone else is a backup) on the calculator page (by the role fields) and How to Use; the wiki gets it at its next update.
- **Bigger desktop layout (2026-11-28, Web v5.0):** desktop only (mobile unchanged): text about a third larger (labels 13–14px, names and inputs 16px, totals 34px), page width 1,400px, same structure. Approved from a mockup.
- **Player picker (Q35): decided 2026-11-28:** built with shadow mode in **Web v4.5**.
- Set in the Phase 7 proposal: posture effect sizes, durability multipliers and floor, aging decay rates by group, the cap-efficiency curve, and the 2nd/3rd per-pick values.
