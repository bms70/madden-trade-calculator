# Madden League Trade Calculator — Web Release v5.0

**Ruleset:** **v5.0** (official), with Ruleset v4.4 running beside it in shadow
**Release theme:** Ruleset v5.0, the "gives" layout and a bigger desktop page, Owner mode, and feedback (built, switched off)
**Ruleset impact:** **Yes.** New trades are judged by Ruleset v5.0. Trades already logged keep the ruleset they were submitted under, and a correction to one is judged by that same ruleset.

## What's new for members

### Ruleset v5.0
The official ruleset changes for the first time since v4.4. Full rule statement: `docs/rules/CANONICAL_RULESET_v5.0.md`. Member guide: the Rules tab.
- **Contract:** a player's cap hit is compared with the usual pay in this league for his position, OVR and experience. A bargain is worth up to about 5% more and an overpay up to about 5% less, along a smooth curve with no tiers. A blank or $0 cap hit counts as the usual pay.
- **Aging by position:** decline starts at 28 for HB; 30 for WR, CB, S, LB, EDGE and FB; 31 for OT, IOL, TE, DT and QB; and 33 for K, P and LS. It starts one year later for players 80+ OVR.
- **Durability:** an injury rating below 88 lowers value slightly, down to 8% less at 75 or below. Blank means no change.
- **Draft picks:** late 1sts (1.17–1.32) sit closer to early 2nds. 2nd- and 3rd-round picks are valued by pick number (2.01 = 47 down to 3.32 = 13). 4th–7th are 8/5/3/1.
- **Long snappers** are valued (0.50×, like K and P).
- **Trades with a CPU team:** a Win-now CPU team asks more for its starters (up to about 13%). A human team warned for trading against its situation counts its receipts up to about 5% lower. Between two human teams this stays information only.
- **Verdicts:**
  - A **like-for-like swap** (the two best players play the same position and are within 5% of each other) is judged as a straight swap.
  - The FAIR window has **1.5 points of give**, so one late pick can't swing a small trade.

### "Gives" layout
Each box now shows what that team **gives**: your team on the left, the other team on the right. The number over each box is the value of what that team gives. Trade History and the commissioner area use the same wording. Stored trades are unchanged.

### Bigger desktop page
On computers the page is wider (1,400px) and the text larger: names and inputs 16px, totals 34px, the verdict 26px. Phones are unchanged.

### Who counts as a starter
Every player card has a "Who counts as a starter?" hint, and How to Use lists the spots: QB1, RB1, FB1, WR1, WR2, TE1, LT1, LG1, C1, RG1, RT1, LEDG1, REDG1, DT1, DT2, WILL1, MIKE1, SAM1, CB1, CB2, FS1, SS1, K1, P1, LS1.

### Feedback (coming soon)
A **Feedback** button is on the calculator. It reads "Coming soon" until the site owner turns it on.

## For commissioners
- **Shadow** now compares the official ruleset with the other one, whichever is official. With v5.0 official, Ruleset v4.4 runs in shadow on every trade, permanently, as a safety net.
- Corrections keep the trade's own ruleset.
- The Shadow table lists each asset by the team that gives it.

## For the site owner: Owner mode
Sign in with GitHub (your account only). The Owner tab is reached from the **Site owner** link at the bottom of the page. Setup steps are in `docs/roadmap/v5/V5_OWNER_MODE_SETUP.md`.
- Every league, with its official ruleset and health.
- **Switch a league to v4.4 or back** with no deploy (type the league name to confirm).
- **Open Commissioner** in any league with no password. Actions are recorded as the site owner.
- New league setup, Manage (rename, password, import secret, archive, teams, picks), contract curve (compare, refit, fit the shape too), repairs, an audit log across leagues, and the feedback inbox with its switch.
- 30 days without use signs you out; **Sign out everywhere** covers a lost device.

## Retired
- **The Excel workbook.** The v4.4 workbook is the last one, and the website is the calculator from v5.0.

## Compatibility
- `accept-trade` takes Web Release v5.0 with the league's official ruleset (v5.0 or v4.4).
- Web v4.5 pages are no longer accepted (cleanup #82, 2026-11-29). A page left open from before the update says "Unsupported Web Release version"; reload and submit again.

## Known
- **Trade #19** (DEN–OMH) is FAIR as logged, but **QUESTIONABLE** under v5.0 once Maddox's injury rating (81) counts. Durability was approved knowing this.

## Maintenance
- **2026-11-29, League context heading:** the panel said "League context (FYI)" even when Ruleset v5.0 counts posture (a trade between a human team and a CPU team). It now says **League context** there, and keeps "(FYI)" between two human teams or on Ruleset v4.4. Trade History shows "(counted in the verdict)" or "(FYI)" the same way. Display only: values and verdicts were already correct. Cache tags `?v=5.0.1`; `web_release` stays v5.0.
- **2026-11-29, corrections use the stored posture:** correcting a trade used the teams' current records and week, so a late correction could move a Ruleset v5.0 human-vs-CPU verdict for reasons unrelated to the fix. A correction now loads the records and week stored with the trade (still editable in the panel); a trade stored without posture gets no posture effect. Cache tags `?v=5.0.2`; `web_release` stays v5.0.
