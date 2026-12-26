# V5_WEB_V5.2_RUNBOOK

**Status:** steps 1–6 done 2026-12-26 (PR #95).

Web Release v5.2 with Ruleset v5.1 launch. **Database and functions go live before the merge.** Both are safe for the live v5.1 page: it keeps using Ruleset v5.0 until the merge, and its trades are still accepted.

| Step | Where | What | Check |
|---|---|---|---|
| 1 | GitHub Desktop | Fetch origin, switch to `release/web-v5.2` | On `release/web-v5.2` |
| 2 | PowerShell, in the repo folder | `npx.cmd supabase db push --remote` | Lists only `20261226200000_web_v5_2_ruleset_v5_1.sql` |
| 3 | PowerShell | `foreach ($f in 'accept-trade','review-trade','commissioner-shadow','owner') { npx.cmd supabase functions deploy $f --no-verify-jwt }` | Four "Deployed" lines |
| 4 | Supabase SQL Editor | `select name, official_ruleset from leagues;` | `v5.1` |
| 5 | GitHub | Merge the release PR. Keep the branch until the cleanup | Pages rebuilds |
| 6 | Browser | Hard refresh (Ctrl+F5) | The header says **Web Release v5.2 · Ruleset v5.1** |
| 7 | Site, Rules tab | Open it | **Franchise Cornerstones** card |
| 8 | Site, League mode | Pick a Superstar or X-Factor QB aged 27–29 rated 87+ | Primary Read names cornerstone or Elite QB protection |
| 9 | Cleanup PR (after launch) | Drop v5.1 from `SUPPORTED_RELEASES`. Redeploy `accept-trade` and `review-trade` | Old pages ask for a reload |
| 10 | GitHub | Tag `v5.2` and publish the release | — |

**Rollback:** Owner mode → switch the league to v4.4 (no deploy). To take the page back to Web v5.1, revert the merge; after the cleanup, also put v5.1 back in `SUPPORTED_RELEASES` and redeploy `accept-trade` and `review-trade`.
