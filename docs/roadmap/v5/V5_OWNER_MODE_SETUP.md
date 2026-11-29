# V5_OWNER_MODE_SETUP: Owner mode sign-in (Web v5.0)

Owner mode is the site owner's area on the website: every league, each league's official ruleset, and the Commissioner area of any league without its password. The owner signs in with GitHub. Only one GitHub account is the owner, identified by its **user ID** (a number that survives a rename). The database checks that on every owner action.

These steps are done once. Steps 1–3 can be done any time before the Web v5.0 launch. Step 4 needs the v5.0 migrations to be pushed first. Nothing here goes in the repo: the client secret stays in GitHub and Supabase only.

## 1. GitHub: create an OAuth app

GitHub → your picture → **Settings** → **Developer settings** → **OAuth Apps** → **New OAuth App**:

| Field | Value |
|---|---|
| Application name | Madden Trade Calculator (owner sign-in) |
| Homepage URL | `https://bms70.github.io/madden-trade-calculator/` |
| Authorization callback URL | `https://<project-ref>.supabase.co/auth/v1/callback` (Supabase shows the exact URL in step 2) |
| Enable Device Flow | Off |

Select **Register application**, then **Generate a new client secret**. Keep the page open: you need the **Client ID** and the **client secret** in step 2. The secret is shown once.

## 2. Supabase: turn on the GitHub provider

Supabase → the project → **Authentication** → **Sign In / Providers** → **GitHub**:
- **Enable Sign in with GitHub**: on.
- **Client ID** and **Client Secret**: from step 1.
- The **Callback URL** shown here is the one step 1 needs. If it differs, update the OAuth app.
- **Save**.

## 3. Supabase: where sign-in returns to

Supabase → **Authentication** → **URL Configuration**:
- **Site URL**: `https://bms70.github.io/madden-trade-calculator/`
- **Redirect URLs** → **Add URL**: `https://bms70.github.io/madden-trade-calculator/**`

## 4. Database: who the owner is (after the v5.0 migrations are pushed)

Supabase → **SQL Editor**, with the owner's GitHub user ID (from `https://api.github.com/users/<login>`, the `"id"` field):

```sql
select * from owner_set_github_user('<github user id>', '<github login>');
```

## 5. First sign-in, then close sign-ups

1. On the website, select **Site owner** at the bottom of any page, then **Sign in with GitHub**, and approve the app.
2. The **Owner** tab appears with the league list.
3. Supabase → **Authentication** → **Sign In / Providers** → **Allow new users to sign up**: **off**, then **Save**. The owner's sign-in keeps working, and nobody else can create an account. Anyone else who reaches the sign-in is refused ("This account isn't the site owner") and their account is removed.

## How it works

- After GitHub, the owner function checks the sign-in and starts an **owner session**: a random token kept in that browser. The database keeps only its SHA-256.
- A session ends on **Sign out**, on **Sign out everywhere** (every browser, for a lost device), or after **30 days without use**.
- **Open Commissioner** enters a league and opens its Commissioner area with no password. Actions there are recorded as **Site owner**, with the `SITE_OWNER` role, and opening a league is audited (`COMMISSIONER_OPENED_BY_OWNER`, at most once per 30 minutes). Commissioners can't use the name "Site owner".
- **Switch to v4.4 / v5.0** changes a league's official ruleset after you type the league name. It's audited `RULESET_CHANGED`. Trades already logged keep their ruleset, and the other ruleset keeps running in shadow.

## If GitHub access is lost

Everything still works from the SQL Editor: the owner commands (`V5_OWNER_TOOLKIT.md`), `owner_set_official_ruleset`, and `owner_set_github_user` to point Owner mode at a different GitHub account. Changing the owner ends every session of the old account.
