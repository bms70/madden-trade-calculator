#!/usr/bin/env python3
"""Comparison and rollback with the previous ruleset, and automatic Mark current: database tests.

Builds a site from before 20270102010000 with trades and calls, applies the
migration, then checks the switch, the calls, the tally, the curves and which
exports become current by themselves. Runs against a SCRATCH Postgres 15+
server, never the live Supabase project.

Usage (from the repo root):
    PGHOST=/tmp PGPORT=5544 PGUSER=postgres python3 tests/previous-ruleset-auto-current-db.test.py

Expected last line: N / N PASS
"""

import hashlib
import json
import os
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CAPTURE = os.path.join(ROOT, "docs", "roadmap", "v5", "capture-2026-11-21")
MIGRATIONS = os.path.join(ROOT, "supabase", "migrations")
MIG = "20270102010000_previous_ruleset_and_auto_current.sql"
DB = "previous_ruleset_test"
LEAGUE = "Test League"
SECRET = "test-secret"
results = []


def check(name, cond, detail=""):
    results.append(bool(cond))
    print(("PASS " if cond else "FAIL ") + name + ("" if cond else f"  {detail}"))


def psql(sql, role=None, db=DB, expect_error=False):
    if role:
        sql = f"set role {role};\n{sql}"
    p = subprocess.run(["psql", "-X", "-q", "-At", "-v", "ON_ERROR_STOP=1", "-d", db], input=sql, capture_output=True, text=True)
    if expect_error:
        return p.returncode != 0, p.stderr
    if p.returncode != 0:
        raise RuntimeError(f"SQL failed:\n{p.stderr}\n--- SQL ---\n{sql[:600]}")
    return p.stdout.strip()


def svc(sql, **k):
    return psql(sql, role="service_role", **k)


def sha(t):
    return hashlib.sha256(t.encode("utf-8")).hexdigest()


def read(name):
    with open(os.path.join(CAPTURE, name), encoding="utf-8") as f:
        return f.read()


def apply(name):
    with open(os.path.join(MIGRATIONS, name), encoding="utf-8") as f:
        psql(f.read())


psql(f"drop database if exists {DB};", db="postgres")
psql(f"create database {DB};", db="postgres")
psql("""
do $$ begin
  if not exists (select from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
end $$;
create schema if not exists extensions; create extension if not exists pgcrypto with schema extensions;
""")
names = sorted(os.listdir(MIGRATIONS))
check("migration present", MIG in names)
for n in [n for n in names if n < MIG]:
    apply(n)
psql(f"insert into leagues (name, import_secret_sha256) values ('{LEAGUE}', '{sha(SECRET)}');")
L = psql("select id from leagues;")
psql(f"""insert into league_teams (league_id, external_team_id, abbreviation, city_name, nickname, controlled_by)
values ('{L}', 9001, 'AAA', 'A', 'As', 'USER'), ('{L}', 9002, 'BBB', 'B', 'Bs', 'CPU');""")
A, B = psql("select string_agg(id::text, ',' order by abbreviation) from league_teams where abbreviation in ('AAA', 'BBB');").split(",")


def shadow(ruleset, verdict="UNFAIR"):
    return {"engine": ruleset, "ruleset": ruleset, "curve_id": None, "A": {"raw": 8, "adj": 8}, "B": {"raw": 8, "adj": 8},
            "verdict": verdict, "distance": 0.1, "mode": "DRAFT_ONLY", "favored": "A", "drivers": []}


def submit(sh, ruleset="v5.3"):
    t = {"web_release": "v5.5", "ruleset_version": ruleset, "user_team_assets": [], "cpu_team_assets": [], "user_raw_value": 8, "cpu_raw_value": 8,
         "user_adjusted_value": 8, "cpu_adjusted_value": 8, "adjusted_gap": 0, "verdict": "FAIR", "evaluation_mode": "DRAFT_ONLY",
         "protection_tier": None, "required_target": None, "fair_maximum": None, "trade_intelligence": [], "suggested_correction": "x"}
    return svc(f"select trade_id from submit_league_trade('{L}', '{A}', '{B}', 'Sam', null, '{json.dumps(t)}'::jsonb, null, '{json.dumps(sh)}'::jsonb);")


def call(tid, c, **k):
    return svc(f"select call from commissioner_shadow_call('{L}', '{tid}', 0, '{c}', null, 'Commish');", **k)


def listed(tid):
    return svc(f"select coalesce(call, '-') || ',' || coalesce(stale_call, '-') from commissioner_shadow_list('{L}') where trade_id = '{tid}';")


def tally():
    return json.loads(psql(f"select league_shadow_tally('{L}');"))


# ---------------------------------------------------------------- before: compared with v4.4
T1 = submit(shadow("v4.4"))
call(T1, "V5_RIGHT")
check("before: a v5.3 trade is compared with v4.4 and counted", listed(T1) == "V5_RIGHT,-" and tally()["compared"] == 1)
trades_before = psql("select md5(string_agg(t::text, '' order by id)) from trades t;")

apply(MIG)
apply(MIG)
check("applies, and again, without touching a trade", psql("select md5(string_agg(t::text, '' order by id)) from trades t;") == trades_before)

# ---------------------------------------------------------------- calls and the tally
check("the old call keeps what it was about", psql("select compared_with from shadow_calls;") == "v4.4" and listed(T1) == "V5_RIGHT,-")
check("the tally leaves v4.4 comparisons out", tally() == {"compared": 0, "differ": 0, "v5_right": 0, "v44_right": 0, "neither": 0, "waiting": 0}, tally())
svc(f"select * from commissioner_shadow_recompute('{L}', '{T1}', 0, '{json.dumps(shadow('v5.2', 'FAIR'))}'::jsonb, 'Commish');")
check("recomputed against v5.2: the v4.4 call becomes an earlier call", listed(T1) == "-,V5_RIGHT")
check("... and the trade counts again", tally()["compared"] == 1 and tally()["differ"] == 0)
T2 = submit(shadow("v5.2"))
call(T2, "V44_RIGHT")
check("a new call is about v5.2", psql(f"select compared_with from shadow_calls where trade_id = '{T2}';") == "v5.2" and listed(T2) == "V44_RIGHT,-")
check("... and counts as the older rules", tally()["v44_right"] == 1 and tally()["differ"] == 1)
check("the call's audit says what was compared", psql(f"select (details ->> 'ruleset') || ',' || (details ->> 'compared_with') || ',' || (details ->> 'other') from audit_events where trade_id = '{T2}' and action = 'SHADOW_CALL';") == "v5.3,v5.2,UNFAIR")
call(T1, "NEITHER")
check("calling again replaces the earlier call", listed(T1) == "NEITHER,-")
check("compared with: v5.3 with v5.2, anything older with v5.3",
      psql("select string_agg(ruleset_compared_with(r), ',' order by r desc) from unnest(array['v5.3', 'v5.2', 'v5.0', 'v4.4', 'v4.2']) r;") == "v5.2,v5.3,v5.3,v5.3,v5.3")

# ---------------------------------------------------------------- rollback
sw = lambda r, **k: psql(f"select official_ruleset || ',' || changed from owner_set_official_ruleset('{LEAGUE}', '{r}');", **k)
bad, err = sw("v4.4", expect_error=True)
check("rollback to v4.4 is refused", bad and "v5.2 or v5.3" in err, err)
check("rollback to v5.2", sw("v5.2") == "v5.2,true")
T3 = submit(shadow("v5.3"), "v5.2")
check("on v5.2, the page submits on v5.2, compared with v5.3", psql(f"select ruleset_version from trades where id = '{T3}';") == "v5.2" and tally()["compared"] == 3)
check("and forward again", sw("v5.3") == "v5.3,true")

# ---------------------------------------------------------------- curves
psql(f"delete from contract_curves; insert into contract_curves (league_id, season, week, method, players, curve, fitted_by, fitted_at, is_current) values "
     f"('{L}', 2028, 1, 'AUTO', 1000, '{{\"a\": 2}}', 'x', now(), true), ('{L}', 2027, 9, 'SEED', 1000, '{{\"a\": 1}}', 'x', now() - interval '30 days', false);")
check("curves: every one, oldest first, by league name", psql("select string_agg(curve ->> 'a', ',') from league_contract_curves(' test league ');", role="anon") == "1,2")
check("curves: nothing for an unknown league", psql("select count(*) from league_contract_curves('Nope');", role="anon") == "0")

# ---------------------------------------------------------------- automatic Mark current
TEAMS = [t["teamId"] for t in json.loads(read("leagueteams.json"))["leagueTeamInfoList"]]
STANDINGS = json.loads(read("standings.json"))
mark_n = lambda: int(psql("select count(*) from audit_events where action = 'SNAPSHOT_MARKED_CURRENT' and actor_role = 'SYSTEM';"))
current = lambda: psql("select current_snapshot_id from leagues;")
newest = lambda: psql("select id from import_snapshots order by first_received_at desc limit 1;")
seq = [0]


def record(route, body):
    svc(f"select 1 from record_snallabot_payload('{sha(SECRET)}', 'pc', 5481323, '{route}', $snb${body}$snb$::jsonb, '{sha(body)}', {len(body.encode())});")


def roster(t, bad=False):
    seq[0] += 1
    return json.dumps({"rosterInfoList": "broken" if bad else [{"rosterId": t, "teamId": t, "age": 25, "playerBestOvr": seq[0] % 99}], "success": True})


def standings(season, stage, week):
    s = json.loads(json.dumps(STANDINGS))
    for r in s["teamStandingInfoList"]:
        r["calendarYear"], r["stageIndex"], r["weekIndex"] = season, stage, week - 1
    return json.dumps(s)


def close():
    """The last export went quiet: what comes next is a new one."""
    psql("update import_snapshots set first_received_at = first_received_at - interval '1 hour', last_received_at = last_received_at - interval '1 hour';")


def export(season, stage, week, skip=(), order_last=None):
    close()
    record("leagueteams", read("leagueteams.json"))
    record("standings", standings(season, stage, week))
    for t in TEAMS:
        if t not in skip:
            record(f"team/{t}/roster", roster(t))
    return newest()


E1 = export(2027, 1, 20, skip=TEAMS[-1:])
check("one roster short: not marked", current() == "" and mark_n() == 0)
record(f"team/{TEAMS[-1]}/roster", roster(TEAMS[-1]))
check("the last roster makes it current, with no wait and no free agents", current() == E1 and mark_n() == 1)
check("audited as automatic", psql("select administrator_name || ',' || (details ->> 'automatic') || ',' || (details ->> 'week') from audit_events where action = 'SNAPSHOT_MARKED_CURRENT';") == "Automatic (complete export),true,20"
      and psql("select current_snapshot_marked_by from leagues;") == "Automatic (complete export)")
record("freeagents/roster", json.dumps({"rosterInfoList": [{"rosterId": 9, "age": 30}], "success": True}))
check("free agents arriving later join it, and it's marked once", current() == E1 and mark_n() == 1)

E2 = export(2027, 2, 1)
check("season to offseason: newer", current() == E2 and mark_n() == 2)
E3 = export(2027, 1, 21)
check("an earlier week never takes over", current() == E2 and mark_n() == 2)
E4 = export(2027, 2, 1)
check("the same week sent again: the newer export", current() == E4 and mark_n() == 3)
E5 = export(2028, 0, 1)
check("offseason to next preseason: newer", current() == E5 and mark_n() == 4)
E6 = export(2028, 0, 2, skip=TEAMS[3:4])
check("incomplete: the league stays on the last complete one", current() == E5 and mark_n() == 4)

svc(f"select * from commissioner_mark_snapshot_current('{L}', '{E4}', 'Commish');")
check("a commissioner can go back by hand", current() == E4)
close()
psql(f"update import_snapshots set last_received_at = now() where id = '{E5}'; update import_snapshots set status = 'RECEIVED' where id <> '{E5}'; update import_snapshots set status = 'RECEIVING' where id = '{E5}';")
record("freeagents/roster", json.dumps({"rosterInfoList": [{"rosterId": 10, "age": 31}], "success": True}))
check("a late piece of an export already used doesn't undo that", current() == E4 and mark_n() == 4)
E7 = export(2028, 0, 2)
check("the next complete export takes over again", current() == E7 and mark_n() == 5)

close()
record("leagueteams", read("leagueteams.json"))
record("standings", standings(2028, 0, 3))
for t in TEAMS:
    record(f"team/{t}/roster", roster(t, bad=(t == TEAMS[5])))
E8 = newest()
check("every roster received but one couldn't be read: not marked", psql(f"select diagnostics ->> 'complete' from import_snapshots where id = '{E8}';") == "true" and current() == E7 and mark_n() == 5)
record(f"team/{TEAMS[5]}/roster", roster(TEAMS[5]))
check("... until it's sent again", current() == E8 and mark_n() == 6)
psql(f"update import_snapshots set auto_marked_at = null, status = 'REJECTED', reviewed_by = 'x' where id = '{E8}'; update leagues set current_snapshot_id = '{E7}';")
check("a rejected export is never used", psql(f"select auto_mark_snapshot_current('{E8}');") == "f" and current() == E7)

# ---------------------------------------------------------------- an error never blocks an export
psql("create or replace function auto_mark_snapshot_current(p_snapshot_id uuid) returns boolean language plpgsql as $$ begin raise exception 'boom'; end; $$;")
E9 = export(2028, 0, 4)
check("if marking fails, the export is still stored", psql(f"select diagnostics ->> 'complete' from import_snapshots where id = '{E9}';") == "true" and current() == E7)
apply(MIG)

# ---------------------------------------------------------------- permissions and settings
check("the import keeps its 30-second limit", "statement_timeout=30s" in psql("select proconfig::text from pg_proc where proname = 'record_snallabot_payload';"))
for role in ("anon", "authenticated"):
    for sql in (f"select auto_mark_snapshot_current('{E9}');", f"select * from commissioner_shadow_list('{L}');", f"select * from owner_set_official_ruleset('{LEAGUE}', 'v5.2');"):
        bad, err = psql(sql, role=role, expect_error=True)
        check(f"{role} can't run {sql.split('(')[0].split()[-1]}", bad and "permission denied" in err, err)

print(f"{sum(results)} / {len(results)} " + ("PASS" if all(results) else "FAIL"))
sys.exit(0 if all(results) else 1)
