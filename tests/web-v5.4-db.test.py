#!/usr/bin/env python3
"""Web v5.4 / Ruleset v5.3: database tests.

Runs against a SCRATCH Postgres 15+ server, never the live Supabase project.
Builds a site on Web v5.3, applies the v5.4 migration, and checks the move to
Ruleset v5.3, submissions from the old and new pages, corrections under each
trade's own ruleset, and the owner's switch.

Usage (from the repo root):
    PGHOST=/tmp PGPORT=5544 PGUSER=postgres python3 tests/web-v5.4-db.test.py

Expected last line: N / N PASS
"""

import hashlib
import json
import os
import random
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CAPTURE = os.path.join(ROOT, "docs", "roadmap", "v5", "capture-2026-11-21")
DB = "web_v54_test"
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


def q(text):
    return "'" + text.replace("'", "''") + "'"


def sha(text):
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def record(route, body_text):
    tag = "$snb$"
    psql("select 1 from public.record_snallabot_payload("
         f"'{sha(SECRET)}', 'pc', 5481323, '{route}', {tag}{body_text}{tag}::jsonb, "
         f"'{sha(body_text)}', {len(body_text.encode('utf-8'))});", role="service_role")


MIG = "20261229030000_web_v5_4_ruleset_v5_3.sql"


def apply(name):
    with open(os.path.join(ROOT, "supabase", "migrations", name), encoding="utf-8") as f:
        psql(f.read())


def trade(release, ruleset, rnd="4th"):
    a = {"id": 1, "type": "Draft Pick", "name": "", "pick": rnd, "timing": "Current draft", "value": 8}
    return {"web_release": release, "ruleset_version": ruleset, "user_team_assets": [a], "cpu_team_assets": [dict(a, id=2)],
            "user_raw_value": 8, "cpu_raw_value": 8, "user_adjusted_value": 8, "cpu_adjusted_value": 8, "adjusted_gap": 0,
            "verdict": "FAIR", "evaluation_mode": "DRAFT_ONLY", "protection_tier": None, "required_target": None,
            "fair_maximum": None, "trade_intelligence": [], "suggested_correction": "No correction needed."}


def submit(lid, t, expect_error=False):
    a, b = psql(f"select string_agg(id::text, ',' order by external_team_id) from (select id, external_team_id from league_teams where league_id = '{lid}' order by external_team_id limit 2) x;").split(",")
    return psql(f"select trade_id from submit_league_trade('{lid}', '{a}', '{b}', 'Tester', null, {q(json.dumps(t))}::jsonb);",
                role="service_role", expect_error=expect_error)


def correct(lid, trade_id, t, expect_error=False):
    return psql(f"select * from review_league_trade('{lid}', '{trade_id}', 'CORRECT', 'Commish', 'fix', {q(json.dumps(t))}::jsonb);",
                role="service_role", expect_error=expect_error)


def ruleset(lid):
    return psql(f"select official_ruleset from leagues where id = '{lid}';")


# ---------------------------------------------------------------- a site on Web v5.3 with three leagues
psql(f"drop database if exists {DB};", db="postgres")
psql(f"create database {DB};", db="postgres")
psql("""
do $$ begin
  if not exists (select from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
end $$;""")
migrations = sorted(os.listdir(os.path.join(ROOT, "supabase", "migrations")))
check("v5.4 migration present", MIG in migrations)
for m in migrations:
    if m < MIG:
        apply(m)
psql("select * from owner_set_github_user('123456', 'owner-login');")
T = sha("tok")
psql(f"select owner_session_start('{T}', '123456', 'owner-login', 'x');", role="service_role")


def league(name):
    global SECRET
    c = json.loads(psql(f"select owner_web_action('{T}', 'CREATE_LEAGUE', null, {q(json.dumps({'name': name}))}::jsonb);", role="service_role"))
    SECRET = c["import_secret"]
    with open(os.path.join(CAPTURE, "leagueteams.json"), encoding="utf-8") as f:
        record("leagueteams", f.read())
    psql(f"select owner_web_action('{T}', 'LOAD_TEAMS', '{c['league_id']}', '{{}}'::jsonb);", role="service_role")
    return c["league_id"]


MAIN, BACK = league(LEAGUE), league("Switched Back")
psql("select * from owner_set_official_ruleset('Switched Back', 'v4.4');")
OLD = submit(MAIN, trade("v5.3", "v5.2"))
before = psql("select md5(string_agg(t::text, '|' order by trade_number)) from trades t;")

apply(MIG)

# ---------------------------------------------------------------- the move
check("a v5.2 league moves to v5.3", ruleset(MAIN) == "v5.3")
check("a league switched back to v4.4 stays there", ruleset(BACK) == "v4.4")
check("audited once, as SYSTEM", psql("select league_id || ',' || actor_role || ',' || (details ->> 'from') || ',' || (details ->> 'to') from audit_events where action = 'RULESET_CHANGED' and actor_role = 'SYSTEM' and administrator_name = 'Web Release v5.4';") == f"{MAIN},SYSTEM,v5.2,v5.3")
check("no stored trade changes", psql("select md5(string_agg(t::text, '|' order by trade_number)) from trades t;") == before)
NEW = league("New League")
check("new leagues start on v5.3", ruleset(NEW) == "v5.3")
check("league lookup returns it", psql(f"select official_ruleset from league_lookup('{LEAGUE}');", role="anon") == "v5.3")

# ---------------------------------------------------------------- submissions
check("the older page (v5.3 / v5.2) still submits until the cleanup", bool(submit(MAIN, trade("v5.3", "v5.2", "5th"))))
for r in ("v5.0", "v4.4"):
    bad, err = submit(MAIN, trade("v5.3", r, "5th"), expect_error=True)
    check(f"... but not on {r}", bad and "uses Ruleset v5.3 now" in err, err[-200:])
T52 = submit(MAIN, trade("v5.4", "v5.3", "6th"))
check("the new page submits on v5.3", psql(f"select web_release || ',' || ruleset_version from trades where id = '{T52}';") == "v5.4,v5.3")
top = dict(trade("v5.4", "v5.3", "5th"), evaluation_mode="TOP_PICK", required_target=160, fair_maximum=192)
TP = submit(MAIN, top)
check("the top-pick path is stored", psql(f"select evaluation_mode || ',' || required_target from trades where id = '{TP}';") == "TOP_PICK,160")
bad, _ = submit(MAIN, dict(top, evaluation_mode="SIDEWAYS", fair_maximum=193), expect_error=True)
check("... and an unknown path is still refused", bad)
for r in ("v5.2", "v5.0", "v4.4"):
    bad, err = submit(MAIN, trade("v5.4", r, "7th"), expect_error=True)
    check(f"the new page can't submit on {r}", bad and "uses Ruleset v5.3 now" in err, err[-200:])
check("a league on v4.4: the new page submits on v4.4", bool(submit(BACK, trade("v5.4", "v4.4"))))
bad, _ = submit(BACK, trade("v5.3", "v5.2"), expect_error=True)
check("... and nobody submits v5 there", bad)

# ---------------------------------------------------------------- corrections keep the trade's ruleset
for tid, own, others in ((OLD, "v5.2", ("v5.3", "v5.0", "v4.4")), (T52, "v5.3", ("v5.2", "v4.4"))):
    for r in others:
        bad, err = correct(MAIN, tid, trade("v5.4", r, "3rd"), expect_error=True)
        check(f"a {own} trade can't be corrected under {r}", bad and "submitted under" in err, err[-200:])
    correct(MAIN, tid, trade("v5.4", own, "7th"))
    check(f"... but can under {own}", psql(f"select current_revision from trades where id = '{tid}';") == "1")

# ---------------------------------------------------------------- the owner's switch
sw = lambda r: psql(f"select official_ruleset || ',' || changed from owner_web_set_official_ruleset('{T}', '{MAIN}', '{r}', '{LEAGUE}');", role="service_role")
check("owner: switch to v4.4 and back to v5.3", sw("v4.4") == "v4.4,true" and sw("v5.3") == "v5.3,true" and ruleset(MAIN) == "v5.3")
sw("v4.4")
check("owner: an older page's v5.2 means v5.3", sw("v5.2") == "v5.3,true")
check("owner SQL command: the same switch", psql(f"select official_ruleset from owner_set_official_ruleset('{LEAGUE}', 'v4.4');") == "v4.4" and psql(f"select official_ruleset from owner_set_official_ruleset('{LEAGUE}', 'v5.3');") == "v5.3")
bad, err = psql(f"select * from owner_web_set_official_ruleset('{T}', '{MAIN}', 'v5.9', '{LEAGUE}');", role="service_role", expect_error=True)
check("owner: unknown ruleset refused", bad and "v4.4 or v5.3" in err)
bad, _ = psql(f"select * from owner_set_official_ruleset('{LEAGUE}', 'v4.4');", role="service_role", expect_error=True)
bad2, _ = psql(f"select * from owner_web_set_official_ruleset('{T}', '{MAIN}', 'v4.4', '{LEAGUE}');", role="anon", expect_error=True)
check("the switches keep their access rules", bad and bad2)

print(f"{sum(results)} / {len(results)} {'PASS' if all(results) else 'FAIL'}")
sys.exit(0 if all(results) else 1)
