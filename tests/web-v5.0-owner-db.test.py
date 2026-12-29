#!/usr/bin/env python3
"""Web v5.0 Owner mode (part 1): database tests.

Runs against a SCRATCH Postgres 15+ server, never the live Supabase project.
Checks the owner entry, owner sessions (start, check, 30 days without use,
sign out, sign out everywhere, owner change), the league list, the official
ruleset toggle (typed name, audit), Commissioner access in any league (audited
once per 30 minutes), the SITE_OWNER role on owner-opened commissioner
actions, and access.

Usage (from the repo root):
    PGHOST=/tmp PGPORT=5544 PGUSER=postgres python3 tests/web-v5.0-owner-db.test.py

Expected last line: N / N PASS
"""

import hashlib
import os
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DB = "web_v50_owner_test"
LEAGUE = "Test League"

results = []


def check(name, cond, detail=""):
    results.append(bool(cond))
    print(("PASS " if cond else "FAIL ") + name + ("" if cond else f"  {detail}"))


def psql(sql, role=None, expect_error=False, db=DB):
    if role:
        sql = f"set role {role};\n{sql}"
    proc = subprocess.run(
        ["psql", "-X", "-q", "-At", "-v", "ON_ERROR_STOP=1", "-v", "VERBOSITY=verbose", "-d", db],
        input=sql, capture_output=True, text=True,
    )
    if expect_error:
        return proc.returncode != 0, proc.stderr
    if proc.returncode != 0:
        raise RuntimeError(f"SQL failed:\n{proc.stderr}\n--- SQL ---\n{sql[:800]}")
    return proc.stdout.strip()


def sha(text):
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def start(token, gh_id, login="owner-login"):
    return psql(f"select owner_session_start('{sha(token)}', '{gh_id}', '{login}', 'test browser');", role="service_role")


def valid(token):
    return psql(f"select valid from owner_session_check('{sha(token)}');", role="service_role") == "t"


# ---------------------------------------------------------------- setup
psql(f"drop database if exists {DB};", db="postgres")
psql(f"create database {DB};", db="postgres")
psql("""
do $$ begin
  if not exists (select from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
end $$;""")
migrations = sorted(os.listdir(os.path.join(ROOT, "supabase", "migrations")))
MIG = "20261129040000_web_v5_owner_mode.sql"
check("owner mode migration present", MIG in migrations)
for m in migrations:
    with open(os.path.join(ROOT, "supabase", "migrations", m), encoding="utf-8") as f:
        psql(f.read())
with open(os.path.join(ROOT, "docs", "roadmap", "v5", "sql", "connect-snallabot.sql"), encoding="utf-8") as f:
    LEAGUE_ID, SECRET = psql(f.read().replace("extensions.", "").replace("<LEAGUE NAME>", LEAGUE)).split("|")
OTHER_ID = psql("insert into leagues (name, status) values ('Empty League', 'ACTIVE') returning id;")

OWNER, STRANGER = "123456", "999"

# ---------------------------------------------------------------- owner entry
check("start: no owner entry yet -> NOT_SET", start("t0", OWNER) == "NOT_SET")
denied, _ = psql(f"select * from owner_set_github_user('{OWNER}', 'owner-login');", role="service_role", expect_error=True)
check("owner entry: SQL Editor only (service role refused)", denied)
bad, err = psql("select * from owner_set_github_user('not-a-number');", expect_error=True)
check("owner entry: GitHub user ID must be a number", bad and "22023" in err)
check("owner entry: set", psql(f"select github_user_id || ',' || github_login from owner_set_github_user('{OWNER}', 'owner-login');") == f"{OWNER},owner-login")

# ---------------------------------------------------------------- sessions
check("start: another GitHub user -> NOT_OWNER", start("s0", STRANGER) == "NOT_OWNER")
check("start: no session stored for a refused user", psql("select count(*) from owner_sessions;") == "0")
bad, err = psql("select owner_session_start('short', '123456', 'x', 'y');", role="service_role", expect_error=True)
check("start: token hash must be SHA-256 hex", bad and "22023" in err)
check("start: the owner -> OK", start("t1", OWNER) == "OK")
check("start: only the hash is stored", psql(f"select count(*) from owner_sessions where token_sha256 = '{sha('t1')}';") == "1"
      and psql("select count(*) from owner_sessions where token_sha256 = 't1';") == "0")
check("check: valid, with the login and one open session",
      psql(f"select valid || ',' || github_login || ',' || open_sessions from owner_session_check('{sha('t1')}');", role="service_role") == "true,owner-login,1")
check("check: unknown token is not valid", not valid("nope"))
psql(f"update owner_sessions set last_used_at = now() - interval '10 days' where token_sha256 = '{sha('t1')}';")
valid("t1")
check("check: using a session moves its last use to now",
      psql(f"select last_used_at > now() - interval '1 minute' from owner_sessions where token_sha256 = '{sha('t1')}';") == "t")
psql(f"update owner_sessions set last_used_at = now() - interval '31 days' where token_sha256 = '{sha('t1')}';")
check("30 days without use: signed out", not valid("t1"))
psql(f"update owner_sessions set last_used_at = now() - interval '29 days' where token_sha256 = '{sha('t1')}';")
check("29 days without use: still signed in", valid("t1"))

check("sign out: ends this session only", start("t2", OWNER) == "OK"
      and psql(f"select owner_sign_out('{sha('t2')}');", role="service_role") == "1" and not valid("t2") and valid("t1"))
start("t3", OWNER)
start("t4", OWNER)
check("sign out everywhere: ends every open session",
      psql(f"select owner_sign_out('{sha('t3')}', true);", role="service_role") == "3" and not valid("t1") and not valid("t3") and not valid("t4"))
bad, err = psql(f"select owner_sign_out('{sha('t3')}', true);", role="service_role", expect_error=True)
check("sign out everywhere: needs a valid session", bad and "28000" in err)

start("t5", OWNER)
check("owner change: the old owner's sessions end",
      psql(f"select sessions_ended from owner_set_github_user('{STRANGER}', 'new-owner');") == "1" and not valid("t5"))
psql(f"select * from owner_set_github_user('{OWNER}', 'owner-login');")
start("t6", OWNER)
psql(f"update site_owner set github_user_id = '{STRANGER}';")
check("owner change by hand: a session must still match the owner entry", not valid("t6"))
psql(f"update site_owner set github_user_id = '{OWNER}';")
check("owner change by hand: and works again once it matches", valid("t6"))

T = sha("t6")

# ---------------------------------------------------------------- league list
rows = psql(f"select league_name || ',' || official_ruleset || ',' || password_set || ',' || snallabot_connected from owner_web_leagues('{T}');", role="service_role").split("\n")
check("leagues: every league, oldest first, with its official ruleset", rows == [f"{LEAGUE},v5.3,false,true", "Empty League,v5.3,false,false"], rows)
bad, err = psql(f"select * from owner_web_leagues('{sha('nope')}');", role="service_role", expect_error=True)
check("leagues: refused without a valid session (28000, answered 401)", bad and "28000" in err)

# ---------------------------------------------------------------- ruleset toggle
bad, err = psql(f"select * from owner_web_set_official_ruleset('{T}', '{LEAGUE_ID}', 'v4.4', 'Wrong League');", role="service_role", expect_error=True)
check("ruleset: the typed name must match", bad and "22023" in err and "Type the league name" in err)
bad, err = psql(f"select * from owner_web_set_official_ruleset('{T}', '{LEAGUE_ID}', 'v3.0', '{LEAGUE}');", role="service_role", expect_error=True)
check("ruleset: only v4.4 or v5.3", bad and "22023" in err)
check("ruleset: switched to v4.4 (name matched ignoring case and spaces)",
      psql(f"select official_ruleset || ',' || changed from owner_web_set_official_ruleset('{T}', '{LEAGUE_ID}', 'v4.4', '  test league ');", role="service_role") == "v4.4,true"
      and psql(f"select official_ruleset from leagues where id = '{LEAGUE_ID}';") == "v4.4")
check("ruleset: audited RULESET_CHANGED as the site owner",
      psql(f"select actor_role || ',' || administrator_name || ',' || (details->>'from') || ',' || (details->>'to') from audit_events where action = 'RULESET_CHANGED' and league_id = '{LEAGUE_ID}';") == "SITE_OWNER,Site owner,v5.3,v4.4")
check("ruleset: the same ruleset again changes nothing",
      psql(f"select changed from owner_web_set_official_ruleset('{T}', '{LEAGUE_ID}', 'v4.4', '{LEAGUE}');", role="service_role") == "f"
      and psql("select count(*) from audit_events where action = 'RULESET_CHANGED';") == "1")
check("ruleset: and back to v5.3 (an older page still says v5.0)", psql(f"select changed from owner_web_set_official_ruleset('{T}', '{LEAGUE_ID}', 'v5.0', '{LEAGUE}');", role="service_role") == "t")
bad, err = psql(f"select * from owner_web_set_official_ruleset('{T}', '00000000-0000-4000-8000-000000000000', 'v4.4', 'x');", role="service_role", expect_error=True)
check("ruleset: unknown league -> P0002 (404)", bad and "P0002" in err)

# ---------------------------------------------------------------- commissioner access
check("open commissioner: returns the league",
      psql(f"select league_id || ',' || league_name from owner_web_open_commissioner('{T}', '{OTHER_ID}');", role="service_role") == f"{OTHER_ID},Empty League")
psql(f"select * from owner_web_open_commissioner('{T}', '{OTHER_ID}');", role="service_role")
check("open commissioner: audited once per 30 minutes",
      psql(f"select count(*) || ',' || min(actor_role) from audit_events where action = 'COMMISSIONER_OPENED_BY_OWNER' and league_id = '{OTHER_ID}';") == "1,SITE_OWNER")
psql("update audit_events set occurred_at = now() - interval '31 minutes' where action = 'COMMISSIONER_OPENED_BY_OWNER';")
psql(f"select * from owner_web_open_commissioner('{T}', '{OTHER_ID}');", role="service_role")
check("open commissioner: audited again after 30 minutes",
      psql("select count(*) from audit_events where action = 'COMMISSIONER_OPENED_BY_OWNER';") == "2")
bad, err = psql(f"select * from owner_web_open_commissioner('{sha('nope')}', '{OTHER_ID}');", role="service_role", expect_error=True)
check("open commissioner: refused without a valid session", bad and "28000" in err)

psql(f"""insert into audit_events (action, administrator_name, league_id, actor_role, details)
         values ('CALENDAR_UPDATED', 'Site owner', '{OTHER_ID}', 'COMMISSIONER', '{{}}'),
                ('CALENDAR_UPDATED', 'Pat', '{OTHER_ID}', 'COMMISSIONER', '{{}}');""")
check("owner-opened commissioner actions are recorded as SITE_OWNER; others unchanged",
      psql("select string_agg(administrator_name || '=' || actor_role, ',' order by administrator_name) from audit_events where action = 'CALENDAR_UPDATED';") == "Pat=COMMISSIONER,Site owner=SITE_OWNER")

# ---------------------------------------------------------------- access
for fn, args in [
    ("owner_session_start", "'x','1','x','x'"),
    ("owner_session_check", "'x'"),
    ("owner_sign_out", "'x', false"),
    ("owner_web_leagues", "'x'"),
    ("owner_web_set_official_ruleset", f"'x', '{LEAGUE_ID}', 'v4.4', 'x'"),
    ("owner_web_open_commissioner", f"'x', '{LEAGUE_ID}'"),
]:
    for role in ("anon", "authenticated"):
        denied, err = psql(f"select {fn}({args});", role=role, expect_error=True)
        check(f"access: {role} cannot call {fn}", denied and "permission denied" in err)
for fn, args in [("owner_session_valid", "'x'"), ("owner_session_require", "'x'")]:
    denied, err = psql(f"select {fn}({args});", role="service_role", expect_error=True)
    check(f"access: {fn} is internal (service role refused)", denied and "permission denied" in err)
for table in ("site_owner", "owner_sessions"):
    denied, err = psql(f"select * from {table};", role="anon", expect_error=True)
    check(f"access: anon cannot read {table}", denied)

passed = sum(results)
print(f"\n{passed} / {len(results)} {'PASS' if passed == len(results) else 'FAIL'}")
sys.exit(0 if passed == len(results) else 1)
