# V5_WEB_V5.1_RUNBOOK

Web Release v5.1 launch (minor; Ruleset v5.0 unchanged). **Database and functions go live before the merge.** Both are safe for the live v5.0 page, which keeps submitting v5.0 / v5.0 until the cleanup.

| Step | Where | What | Check |
|---|---|---|---|
| 1 | PowerShell, in the repo folder | `git fetch`, `git checkout release/web-v5.1`, `git pull` | On `release/web-v5.1` |
| 2 | PowerShell | `npx.cmd supabase db push --remote` | Lists only `20261130010000_web_v5_1.sql` |
| 3 | PowerShell | `foreach ($f in 'accept-trade','review-trade','commissioner-login','commissioner-session-check','commissioner-audit-log','commissioner-teams','commissioner-picks','commissioner-snapshots','commissioner-activity','commissioner-shadow','commissioner-feedback','owner') { npx.cmd supabase functions deploy $f --no-verify-jwt }` | Twelve "Deployed" lines (`commissioner-feedback` is new) |
| 4 | Supabase SQL Editor | `select name, export_stale_hours, current_draft_year from leagues;` | Every league shows 72 |
| 5 | Supabase SQL Editor | `select league_export_status(id) from leagues where status = 'ACTIVE';` | `stale` false if an export arrived in the last 72 hours |
| 6 | Site, Owner tab | Reload the league list | Each card shows the Shadow tally and Current draft; a stale warning only if exports are behind |
| 7 | GitHub | Merge the release PR (`release/web-v5.1` into `main`). Keep the branch until the cleanup | Pages rebuilds |
| 8 | Browser | Hard refresh (Ctrl+F5) | The header says **Web Release v5.1 · Ruleset v5.0** |
| 9 | Site, League mode | Enter the league and choose two teams | **Draft picks these two teams own** lists both teams' picks |
| 10 | Site, Trade History | Open a trade with a tracked pick | The pick shows whose it was, e.g. "(2029, KC's pick)" |
| 11 | Site, Owner → Feedback | **Turn on** | The calculator button says **Feedback**. In League mode the form offers **This league's commissioner** |
| 12 | Site, League mode → Feedback | Send a test to the commissioner, then Commissioner → **Feedback** | It's listed; mark it Done with a note (audit log shows FEEDBACK_MARKED) |
| 13 | Cleanup PR (after launch) | Drop v5.0 from `SUPPORTED_RELEASES`. Redeploy `accept-trade` and `review-trade` | Old pages say "Unsupported Web Release version" and the member reloads |
| 14 | Release | Tag `v5.1` and publish the release. Push the wiki | — |

**After the draft:** the first complete export with the draft class on rosters rolls the draft over by itself. Check Commissioner → Draft picks for "completed automatically" and Owner → Manage → contract curve for an **AUTO** fit from that export. If it doesn't happen within a day of the draft, select **Draft complete** and report it.

**Rollback of the page:** revert the merge on `main`. The database and functions stay; they're compatible with the v5.0 page.
