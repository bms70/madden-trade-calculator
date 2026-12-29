# V5_WEB_V5.4_RUNBOOK

**Status:** steps 1–7 done 2026-12-28 (PR #110).

Web Release v5.4 with Ruleset v5.3 launch. **Database and functions go live before the merge.** Both are safe for the live v5.3 page: it keeps using Ruleset v5.2 until the merge, and its trades are still accepted.

| Step | Where | What | Check |
|---|---|---|---|
| 1 | GitHub Desktop | Fetch origin, switch to `release/web-v5.4` | On `release/web-v5.4` |
| 2 | PowerShell, in the repo folder | `npx.cmd supabase db push --remote` | Lists only `20261229030000_web_v5_4_ruleset_v5_3.sql` |
| 3 | PowerShell | `foreach ($f in 'accept-trade','review-trade','commissioner-shadow','owner') { npx.cmd supabase functions deploy $f --no-verify-jwt }` | Four "Deployed" lines |
| 4 | Supabase SQL Editor | `select name, official_ruleset from leagues;` | `v5.3` |
| 5 | GitHub | Merge the release PR. Keep the branch until the cleanup | Pages rebuilds |
| 6 | Browser | Hard refresh (Ctrl+F5) | The header says **Web Release v5.4 · Ruleset v5.3** |
| 7 | Site, Practice mode | User Team gives 1.12, CPU Team gives 1.07 | **LEAGUE-BREAKING**, favors User Team, and the Primary Read says "Moving up to a top pick" |
| 8 | Cleanup PR (after launch) | Drop v5.3 from `SUPPORTED_RELEASES`. Redeploy `accept-trade` and `review-trade` | Old pages ask for a reload |
| 9 | GitHub | Tag `v5.4` and publish the release | — |

**Rollback:** Owner mode → switch the league to v4.4 (no deploy). To take the page back to Web v5.3, revert the merge; after the cleanup, also put v5.3 back in `SUPPORTED_RELEASES` and redeploy `accept-trade` and `review-trade`.
