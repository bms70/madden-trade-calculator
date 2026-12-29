# V5_WEB_V5.3_RUNBOOK

**Status:** done 2026-12-28 (PRs #108, #109; tag `v5.3`).

Web Release v5.3 with Ruleset v5.2 launch. **Database and functions go live before the merge.** Both are safe for the live v5.2 page: it keeps using Ruleset v5.1 until the merge, and its trades are still accepted.

| Step | Where | What | Check |
|---|---|---|---|
| 1 | GitHub Desktop | Fetch origin, switch to `release/web-v5.3` | On `release/web-v5.3` |
| 2 | PowerShell, in the repo folder | `npx.cmd supabase db push --remote` | Lists only `20261228210000_web_v5_3_ruleset_v5_2.sql` |
| 3 | PowerShell | `foreach ($f in 'accept-trade','review-trade','commissioner-shadow','owner') { npx.cmd supabase functions deploy $f --no-verify-jwt }` | Four "Deployed" lines |
| 4 | Supabase SQL Editor | `select name, official_ruleset from leagues;` | `v5.2` |
| 5 | GitHub | Merge the release PR. Keep the branch until the cleanup | Pages rebuilds |
| 6 | Browser | Hard refresh (Ctrl+F5) | The header says **Web Release v5.3 · Ruleset v5.2** |
| 7 | Site, Practice mode | Add a Draft Pick, Next year, Round 1 | **Future 1st**, 67.6, and no Projected box |
| 8 | Cleanup PR (after launch) | Drop v5.2 from `SUPPORTED_RELEASES`. Redeploy `accept-trade` and `review-trade` | Old pages ask for a reload |
| 9 | GitHub | Tag `v5.3` and publish the release | — |

**Rollback:** Owner mode → switch the league to v4.4 (no deploy). To take the page back to Web v5.2, revert the merge; after the cleanup, also put v5.2 back in `SUPPORTED_RELEASES` and redeploy `accept-trade` and `review-trade`.
