# V5_WEB_V4.5_SPEC: Shadow mode and player picker

**Web Release v4.5 · Ruleset v4.4 (official, unchanged) · Ruleset v5.0 candidate (shadow).** Phase 8. Drafted 2026-11-28; questions Q36–Q43 decided the same day (below). Rules and values: [`V5_PHASE7_PROPOSAL.md`](V5_PHASE7_PROPOSAL.md) (Gate C).

Four parts: the v5.0 candidate engine, shadow mode, the player picker and the contract curve as league data. Members see nothing new except the picker and the injury-rating field. Everything v5 shows up for the commissioner only.

## 1. v5.0 candidate engine (`valuation-v5.js`)

- **A new file.** `valuation.js` stays frozen and byte-identical to `ruleset-v4.4-baseline`. The v5 file may copy v4.4 code, but it never imports or changes it.
- **Same entry points and result shape as v4.4.** It also takes a **context**: both teams' control (human / CPU), the posture shown (strength `s`, label, warning codes from the v4.0 FYI), and the league's contract curve.
- **Implements the proposal exactly:**
  - posture: CPU Win-now starters ×(1 + 4π% · s); a warned human team in a trade with a CPU team ×(1 − 1.5π% · s); nothing between two humans
  - LS ×0.50
  - pick values
  - durability
  - aging by position (+1 year for 80+)
  - contract S-curve: true rookie vs 1+ years; ×1.10 ± 5% · e · w; last year w = 11/16; an overpay loses up to ¼ of the control bonus; groups with fewer than 10 players use the position's combined fit; a blank cap hit counts at the usual price
  - the verdict rules: a same-position swap within 5% uses the even window; 1.5-point tolerance
- **Factor switches.** Each of the seven changes can be turned off one at a time, which reverts that change to v4.4 behaviour. Only the Shadow list's "what drove it" uses this (§2).
- **Also runs in Node,** for tests and recomputes.
- **Tests (`tests/ruleset-v5.0-candidate.test.js`):**
  - The five worked trades reproduce the proposal's values to 0.01, with these verdicts: #12 QUESTIONABLE (0.5% outside), #15 QUESTIONABLE with SF favored (2.2% outside), and #16, #18 and #19 FAIR.
  - Every row of the asset-detail table reproduces.
  - Unit tests for each change: the pick table, the Early/Mid/Late averages, the durability table, the aging starts, and the contract examples (Fulton ×1.12, Oliver ×1.08, Watson ×1.06, Jackson ×1.07).
  - With every switch off, the engine reproduces v4.4 on `parity-scenarios-v4.4.json`.

## 2. Shadow mode

**On every League submission** the page runs both engines. The member sees v4.4 only: the verdict, the text and the Submit line are unchanged. The submission adds a `shadow` object with:
- the engine version (`v5.0-candidate.1`)
- the curve ID
- both sides' raw and adjusted values
- the verdict, the evaluation mode, and the distance from the FAIR window (after the 1.5-point tolerance)
- the per-asset adjusted values
- the drivers

**Drivers** are computed in the browser at submission. A change counts as a driver when switching it off moves the gap by at least 0.5 points or changes the verdict. Possible drivers: contract, picks, aging, durability, posture, LS, verdict rule.

**Stored** in `trades.shadow` (jsonb, at most 8000 characters). `accept-trade` checks its shape but doesn't recompute it. Like the v4.4 numbers, it's the browser's work, audited by the commissioner.

**Commissioner → Shadow (new collapsible panel):**
- By default, trades where v5.0 and v4.4 **disagree**: a different verdict, or v5 moved the distance by **2% or more** (Q43). An **All trades** toggle shows the rest. Human-vs-human trades are hidden unless toggled on (Q37). For each trade: v4.4 verdict → v5.0 verdict, distance, the drivers, and the two teams with their human/CPU control.
- Expand a trade to see a per-asset table (v4.4 vs v5.0 values).
- **Call:** *v4.4 right* / *v5.0 right* / *neither*, with an optional note (audited `SHADOW_CALL`). The call can be changed later.
- A **tally** for Gate D: human-vs-CPU disagreements, the calls, and how many trades are left of the 15.
- **Recompute** (Q38) reruns v5 in the commissioner's browser against the trade as stored now. It's used for trades from before v4.5, after a correction, and after a curve refit.

**Review queue:** a trade whose v5.0 verdict differs from v4.4 is flagged **v5 differs**. This is information only; it never blocks anything.

## 3. Player picker (League mode)

- A **Pick a player** search box on each player row. It searches the **giving team's** players (active roster, IR and practice squad, each tagged; Q41) in the league's current export (the commissioner's choice, else the newest), from `player_history_latest`. You can type a name, or pick a position and then scroll.
- **It fills:**
  - name
  - position (v4.4 mapping, plus LS from v5)
  - OVR, age
  - dev trait
  - cap hit ($M)
  - years left
  - years in league (`years_pro`)
  - **injury rating** (a new field)
- **Roles stay manual.**
- **Every field stays editable.** A field changed after the picker filled it gets an **edited** marker on screen. Each asset in the snapshot records `source`: snapshot ID, Madden player ID, the filled values, and the list of edited fields.
- **Review queue:** **Hand-edited (field list)**, flagged per trade.
- **Ledger:** a picked player links to the Madden player directly, with no name-matching. Hand-typed players still go through today's matching.
- **Injury rating** (Q40): shown in League mode as an optional field (blank = no effect). v4.4 ignores it; only the shadow engine uses it.
- **Practice mode is unchanged:** no picker and no injury field.

## 4. Contract curve as league data

- **New table `contract_curves`:** league, season, source export, fitted-at time, method (`seed` / `auto` / `manual`), and the curve JSON in the same shape as [`data/contract-curve-2027-wk9.json`](data/contract-curve-2027-wk9.json). One row is **current** per league, and older rows are kept so any trade can be re-checked against the curve it used.
- **Seed:** the migration loads the week 9 file as the main league's first curve (method `seed`). The league is named in the release step, not in the repo.
- **Automatic refit:** this runs on the **first export after Draft complete** (Q42), so that the rookies' contracts are in it. The S-curve **shape is held** and only each group's offset and spread are refit, which is closed-form and runs in SQL. The refit method has to reproduce the seed file's offsets and spreads from the week 9 export (a build check).
- **Manual refit:** Owner mode (Web v5.0) adds this, including refitting the shape. Until then the owner can run it as an SQL command.
- **Browser access:** the page reads the current curve with the league data it already loads.

## Backend

- **Migration `2026120xxxxxxx_web_v4_5_shadow_and_picker.sql`:**
  - `trades.shadow`, `shadow_calls`, `contract_curves` and the refit function. The refit is hooked into the receiver when Draft complete is pending.
  - `submit_league_trade(..., p_shadow)`.
  - `commissioner_shadow_list`, `commissioner_shadow_call`, `commissioner_shadow_recompute` (store a recomputed shadow).
  - A read of the roster for the picker.
  - A review flag for hand-edited fields.
  - New audit actions `SHADOW_CALL` and `SHADOW_RECOMPUTED`.
- **Edge Functions:**
  - `accept-trade` validates `shadow` and each asset's `source`.
  - New `commissioner-shadow` (LIST, CALL, RECOMPUTE).
  - `review-trade`: a correction recomputes the shadow and clears any call; the old result and call stay in the audit log (Q39).
- **Release:** the header becomes Web v4.5 and `web_release` becomes v4.5, with new cache tags. `SUPPORTED_RELEASES` gets `"v4.5": "v4.4"`, and v4.0 stays accepted until the runbook cleanup. Deploy the functions before the merge.
- **Tests:**
  - the new engine test
  - web-league-mode additions (picker, edited markers, shadow payload)
  - web-functions additions (shadow and source validation)
  - a Python DB suite `web-v4.5-db.test.py` (submission, calls, recompute, curve seed and refit)
  - Playwright checks with Supabase stubbed

## Build order (separate sessions)

1. **Engine and its tests.** No DB, no deploy. **Done 2026-11-29:** `valuation-v5.js`, `tests/ruleset-v5.0-candidate.test.js`.
2. **Shadow mode and the curve.** Migration, functions, the Shadow panel.
3. **Picker.** Then release bumps, runbook, docs and wiki.

## Decisions (Q36–Q43, 2026-11-28)

| # | Question | Decision |
|---|---|---|
| 36 | Release number (a DB and snapshot change is normally a major release, and v5.0 is reserved) | **Web v4.5** |
| 37 | Shadow on human-vs-human trades? | **Run and store**; hidden by default in the Shadow list; never counted for Gate D |
| 38 | Backfill trades logged before v4.5? | **Yes, with Recompute** in the Shadow panel |
| 39 | After a commissioner correction? | **Recompute and clear the call**; the old result and call stay in the audit log |
| 40 | Injury rating field for members? | **Shown** in League mode, optional, filled by the picker |
| 41 | Picker players? | **Active roster, IR and practice squad**, each tagged |
| 42 | Curve refit timing? | **First export after Draft complete** (rookie contracts included) |
| 43 | Shadow list default? | **Different verdict, or a distance change of 2%+**; an **All trades** toggle shows the rest. The 2% can be tuned in testing without a release |
