# V5_WEB_V4.5_RUNBOOK

Web Release v4.5 launch: Ruleset v5.0 shadow mode and the player picker. Ruleset v4.4 stays official and unchanged. **Database and functions go live before the merge**; both are safe for the live v4.0 site.

| Step | Where | What | Check |
|---|---|---|---|
| 1 | PowerShell, in the repo folder | `git fetch`, `git checkout release/web-v4.5`, `git pull` | On `release/web-v4.5` |
| 2 | PowerShell | `npx.cmd supabase db push --remote` | Lists only `20261129010000_web_v4_5_shadow_and_curve.sql` and `20261129020000_web_v4_5_player_picker.sql` |
| 3 | PowerShell | `npx.cmd supabase functions deploy accept-trade --no-verify-jwt`, then the same for `review-trade` and `commissioner-shadow` | Three "Deployed" lines |
| 4 | Supabase SQL Editor | `select method, season, week, players from contract_curves where is_current;` | One row: `SEED`, 2027, 9, 1698 |
| 5 | Supabase SQL Editor | `select * from owner_contract_curve_check('<LEAGUE NAME>', 2027, 9);` | For each group, `n_fit` = `n_now`, and the fitted offset and spread match the current ones to about 0.001. If not, send a screenshot (the method or roster statuses need a look); nothing has changed yet |
| 6 | GitHub | Merge the release PR (`release/web-v4.5` into `main`); keep the branch until the cleanup | Pages rebuilds |
| 7 | Browser | Hard refresh (Ctrl+F5) | Header says **Web Release v4.5** |
| 8 | Site, League mode | Choose two teams, add a player, open him and use **Pick a player** (don't submit) | The list shows the other team's players; picking fills every field but the roles; changing OVR marks it **edited**; **Injury rating** shows |
| 9 | Site, Commissioner | Sign in, open **Shadow**, select **Recompute N trades without a current result** | Every logged trade gets a v5.0 result. #12 and #15 show FAIR → QUESTIONABLE; #19 stays FAIR (see note) but shows the balance moving toward OMH |
| 10 | Site, Commissioner → Shadow | Make the calls from Phase 7: #12 and #15 **v5.0 right** | The tally counts them |
| 11 | Cleanup (after members have reloaded, same day is fine) | Maintenance PR: accept only v4.5; redeploy `accept-trade` and `review-trade` | Old pages say "Unsupported Web Release version" and the member reloads |
| 12 | Release | Tag `v4.5` and publish the release; push the wiki | — |

**Note on step 9:** trades logged before v4.5 have no injury rating, so their v5.0 result has durability ×1.00: #19 shows FAIR, as in the Phase 7 proposal. With Maddox's rating (81) it would be QUESTIONABLE, the known disagreement recorded in `V5_PHASE7_PROPOSAL.md`. To see that, a correction adding the rating recomputes it.
