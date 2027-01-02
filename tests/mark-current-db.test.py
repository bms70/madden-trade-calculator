#!/usr/bin/env python3
"""Mark current as soon as an export is complete: database tests.

Runs against a SCRATCH Postgres 15+ server, never the live Supabase project.

Usage (from the repo root):
    PGHOST=/tmp PGPORT=5544 PGUSER=postgres python3 tests/mark-current-db.test.py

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
MIG = "20261228200000_mark_complete_export_current.sql"
DB = "mark_current_test"
SECRET = "test-secret"
results = []


def check(name, cond, detail=""):
    results.append(bool(cond))
    print(("PASS " if cond else "FAIL ") + name + ("" if cond else f"  {detail}"))


def psql(sql, role=None, db=DB, expect_error=False):
    if role:
        sql = f"set role {role};\n{sql}"
    p = subprocess.run(["psql", "-X", "-q", "-At", "-v", "ON_ERROR_STOP=1", "-d", db],
                       input=sql, capture_output=True, text=True)
    if expect_error:
        return p.returncode != 0, p.stderr
    if p.returncode != 0:
        raise RuntimeError(f"SQL failed:\n{p.stderr}\n--- SQL ---\n{sql[:600]}")
    return p.stdout.strip()


def sha(t):
    return hashlib.sha256(t.encode("utf-8")).hexdigest()


def read(name):
    with open(os.path.join(CAPTURE, name), encoding="utf-8") as f:
        return f.read()


def record(route, body):
    psql("select 1 from public.record_snallabot_payload("
         f"'{sha(SECRET)}', 'pc', 5481323, '{route}', $snb${body}$snb$::jsonb, '{sha(body)}', {len(body.encode())});",
         role="service_role")


def newest():
    return psql("select id from import_snapshots order by first_received_at desc limit 1;")


def mark(snap, expect_error=False, role="service_role"):
    return psql(f"select changed from commissioner_mark_snapshot_current('{LEAGUE_ID}', '{snap}', 'Commish');",
                role=role, expect_error=expect_error)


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
for n in names:
    with open(os.path.join(MIGRATIONS, n), encoding="utf-8") as f:
        psql(f.read())
psql(f"insert into leagues (name, import_secret_sha256) values ('Test League', '{sha(SECRET)}');")
LEAGUE_ID = psql("select id from leagues;")

teams = [t["teamId"] for t in json.loads(read("leagueteams.json"))["leagueTeamInfoList"]]
roster = lambda t: json.dumps({"rosterInfoList": [{"rosterId": t, "teamId": t, "age": 25}], "success": True})

record("leagueteams", read("leagueteams.json"))
record("standings", read("standings.json"))
for t in teams[:-1]:
    record(f"team/{t}/roster", roster(t))
snap = newest()
failed, err = mark(snap, expect_error=True)
check("one roster missing: still waits", failed and "still arriving" in err, err)
check("nothing was marked", psql("select current_snapshot_id is null from leagues;") == "t")

record(f"team/{teams[-1]}/roster", roster(teams[-1]))
check("the last roster completes it", psql(f"select diagnostics ->> 'complete' from import_snapshots where id = '{snap}';") == "true")
# From 20270102010000 it marks itself; marking by hand works the same.
psql("update leagues set current_snapshot_id = null; delete from audit_events where action = 'SNAPSHOT_MARKED_CURRENT';")
check("complete: marked right away", mark(snap) == "t")
check("it's the league's current export", psql(f"select current_snapshot_id = '{snap}' from leagues;") == "t")
check("marking it again changes nothing", mark(snap) == "f")
check("one audit entry", psql("select count(*) from audit_events where action = 'SNAPSHOT_MARKED_CURRENT';") == "1")

record("freeagents/roster", json.dumps({"rosterInfoList": [{"rosterId": 9, "age": 30}], "success": True}))
check("a late piece joins the same export", newest() == snap and
      psql(f"select count(*) from player_history where snapshot_id = '{snap}' and team_id is null;") == "1")

psql("update import_snapshots set last_received_at = now() - interval '11 minutes', first_received_at = now() - interval '12 minutes';")
record("standings", read("standings.json"))
part = newest()
failed, err = mark(part, expect_error=True)
check("a new, barely started export waits", part != snap and failed and "still arriving" in err, err)
psql(f"update import_snapshots set last_received_at = now() - interval '11 minutes' where id = '{part}';")
check("incomplete, after 10 quiet minutes: allowed, as before", mark(part) == "t")
for role in ("anon", "authenticated"):
    failed, err = mark(snap, expect_error=True, role=role)
    check(f"{role} can't mark an export", failed and "permission denied" in err, err)

print(f"{sum(results)} / {len(results)} " + ("PASS" if all(results) else "FAIL"))
sys.exit(0 if all(results) else 1)
