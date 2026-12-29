# V5_WEB_V5.5_RUNBOOK

**Status:** steps 1–7 done 2026-12-29 (PR #112).

Web Release v5.5 launch: league rules and full team names. Ruleset v5.3 is unchanged. **Database and functions go live before the merge.** Both are safe for the live v5.4 page: the rules start off, and v5.4 trades are still accepted.

| Step | Where | What | Check |
|---|---|---|---|
| 1 | GitHub Desktop | Fetch origin, switch to `release/web-v5.5` | On `release/web-v5.5` |
| 2 | PowerShell, in the repo folder | `npx.cmd supabase db push --remote` | Lists only `20261230010000_web_v5_5_league_rules.sql` and `20261230020000_full_team_names.sql` |
| 3 | PowerShell | `foreach ($f in 'accept-trade','review-trade','commissioner-teams') { npx.cmd supabase functions deploy $f --no-verify-jwt }` | Three "Deployed" lines |
| 4 | GitHub | Merge the release PR. Keep the branch until the cleanup | Pages rebuilds |
| 5 | Browser | Hard refresh (Ctrl+F5) | The header says **Web Release v5.5 · Ruleset v5.3** |
| 6 | Site, Commissioner → League rules | Add your name at the top, set each user team's captains, then turn on both rules | "verdict rule and captain rule on" |
| 7 | Site, League mode | Put a captain in a trade | **Not allowed**, naming him |
| 8 | Cleanup PR (after launch) | Drop v5.4 from `SUPPORTED_RELEASES`. Redeploy `accept-trade` and `review-trade` | Old pages ask for a reload |
| 9 | GitHub | Tag `v5.5` and publish the release | — |

**Rollback:** turn both rules off in Commissioner → League rules (no deploy). To take the page back to Web v5.4, revert the merge; after the cleanup, also put v5.4 back in `SUPPORTED_RELEASES` and redeploy `accept-trade` and `review-trade`.
