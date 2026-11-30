# V5_WEB_V5.0_RUNBOOK

Web Release v5.0 launch: Ruleset v5.0 becomes official, and Ruleset v4.4 runs in shadow. **Database and functions go live before the merge.** Both are safe for the live v4.5 site, which keeps submitting v4.5 / v4.4 until the cleanup.

Before launch, do steps 1–3 of `V5_OWNER_MODE_SETUP.md`: the GitHub OAuth app, the GitHub provider in Supabase, and the URL configuration.

| Step | Where | What | Check |
|---|---|---|---|
| 1 | PowerShell, in the repo folder | `git fetch`, `git checkout release/web-v5.0`, `git pull` | On `release/web-v5.0` |
| 2 | PowerShell | `npx.cmd supabase db push --remote` | Lists only `20261129030000_web_v5_rulesets.sql`, `20261129040000_web_v5_owner_mode.sql` and `20261129050000_web_v5_owner_mode_2.sql` |
| 3 | PowerShell | `foreach ($f in 'accept-trade','review-trade','commissioner-login','commissioner-session-check','commissioner-audit-log','commissioner-teams','commissioner-picks','commissioner-snapshots','commissioner-activity','commissioner-shadow','owner') { npx.cmd supabase functions deploy $f --no-verify-jwt }` | Eleven "Deployed" lines |
| 4 | Supabase SQL Editor | `select name, official_ruleset from leagues;` | Every league shows `v5.0` |
| 5 | Supabase SQL Editor | `select l.name, c.method from leagues l join contract_curves c on c.league_id = l.id and c.is_current;` | One row per league |
| 6 | Supabase SQL Editor | `select * from owner_set_github_user('<github user id>', '<github login>');` | One row with your ID |
| 7 | GitHub | Merge the release PR (`release/web-v5.0` into `main`). Keep the branch until the cleanup | Pages rebuilds |
| 8 | Browser | Hard refresh (Ctrl+F5) | The header says **Web Release v5.0 · Ruleset v5.0**. The boxes read **USER TEAM GIVES** / **CPU TEAM GIVES**. The Feedback button says "Coming soon" |
| 9 | Site | **Site owner** at the bottom → **Sign in with GitHub** → approve | The Owner tab shows every league with **Ruleset v5.0** |
| 10 | Supabase → Authentication → Sign In / Providers | **Allow new users to sign up**: off → Save | Your sign-in still works after a refresh |
| 11 | Site, League mode | Enter the league and choose two teams. Build a trade (don't submit) | The verdict is from v5.0. The picker lists LS |
| 12 | Site, Owner → **Open Commissioner** | The Commissioner area opens with no password | The session line says "as the site owner". **Shadow** works |
| 13 | Site, Commissioner → Shadow | **Recompute N trades without a current result**, if offered | Older trades (logged under v4.4) show v5.0 in shadow. New trades show v4.4 in shadow |
| 14 | Supabase SQL Editor | The health checks (Build and Calculation Guide, section 11) | Nothing stuck. One current curve per league |
| 15 | Cleanup PR (after launch) | Drop v4.5 from `SUPPORTED_RELEASES`. Redeploy `accept-trade` and `review-trade` | Old pages say "Unsupported Web Release version" and the member reloads |
| 16 | Release | Tag `v5.0` and publish the release. Push the wiki | — |

**Rollback without a deploy:** Owner → the league → **Switch to v4.4** (type the league name). Members see v4.4 verdicts from their next trade, and v5.0 keeps running in shadow. If Owner mode is unavailable, use the SQL Editor: `select * from owner_set_official_ruleset('<league name>', 'v4.4');`.

**Rollback of the page:** revert the merge on `main`. The database and functions stay; they are compatible with the v4.5 page.
