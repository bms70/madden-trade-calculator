#!/usr/bin/env python3
"""Large free-agent lists: database tests.

Runs against a SCRATCH Postgres 15+ server, never the live Supabase project.
Stores the same 1,200-player free-agent list before and after
20261228190000_faster_import_history.sql and checks that the history rows are
identical, that the helpers are inlined, and that it fits well inside the API's
8-second limit.

Usage (from the repo root):
    PGHOST=/tmp PGPORT=5544 PGUSER=postgres python3 tests/import-speed-db.test.py

Expected last line: N / N PASS
"""

import hashlib
import json
import os
import subprocess
import sys
import time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CAPTURE = os.path.join(ROOT, "docs", "roadmap", "v5", "capture-2026-11-21")
MIGRATIONS = os.path.join(ROOT, "supabase", "migrations")
MIG = "20261228190000_faster_import_history.sql"
DB = "import_speed_test"
SECRET = "test-secret"
results = []


def check(name, cond, detail=""):
    results.append(bool(cond))
    print(("PASS " if cond else "FAIL ") + name + ("" if cond else f"  {detail}"))


def psql(sql, role=None, db=DB):
    if role:
        sql = f"set role {role};\n{sql}"
    p = subprocess.run(["psql", "-X", "-q", "-At", "-v", "ON_ERROR_STOP=1", "-d", db],
                       input=sql, capture_output=True, text=True)
    if p.returncode != 0:
        raise RuntimeError(f"SQL failed:\n{p.stderr}\n--- SQL ---\n{sql[:600]}")
    return p.stdout.strip()


def sha(t):
    return hashlib.sha256(t.encode("utf-8")).hexdigest()


def record(route, body):
    start = time.time()
    psql("set statement_timeout = '8s'; select 1 from public.record_snallabot_payload("
         f"'{sha(SECRET)}', 'pc', 5481323, '{route}', $snb${body}$snb$::jsonb, '{sha(body)}', {len(body.encode())});",
         role="service_role")
    return time.time() - start


def apply(name):
    with open(os.path.join(MIGRATIONS, name), encoding="utf-8") as f:
        psql(f.read())


def rows():
    return psql("select md5(string_agg((to_jsonb(h) - 'payload_id' - 'snapshot_id' - 'received_at')::text, '|' order by roster_id)), count(*)"
                " from player_history h where team_id is null;")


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
    if n < MIG:
        apply(n)
psql(f"insert into leagues (name, import_secret_sha256) values ('Test League', '{sha(SECRET)}');")

with open(os.path.join(CAPTURE, "team-roster-excerpt.json"), encoding="utf-8") as f:
    sample = json.load(f)["rosterInfoList"]
players = []
for i in range(1200):
    p = dict(sample[i % len(sample)], rosterId=600000000 + i, teamId=0, isFreeAgent=True, age=21 + i % 18)
    if i % 50 == 0:
        p.update(age="33", capHit=1.5, devTrait=None, isOnIR="yes")   # wrong types are stored as blank
        p.pop("draftPick", None)
    players.append(p)
body = json.dumps({"rosterInfoList": players, "success": True})

before = record("freeagents/roster", body)
old = rows()
check("before: 1,200 rows", old.endswith("|1200"), old)
psql("delete from player_history; delete from import_payloads; delete from import_snapshots;")

apply(MIG)
after = record("freeagents/roster", body)
new = rows()
check("after: the same rows, field for field", new == old, f"{old} / {new}")
check("no failed payloads", psql("select count(*) from import_payloads where history_status is distinct from 'DONE';") == "0")
plan = psql("explain (verbose) select import_int(p, 'age'), import_bool(p, 'isOnIR') from jsonb_array_elements('[{}]'::jsonb) p;")
check("helpers are inlined", "import_int" not in plan and "import_bool" not in plan, plan)
check("faster than before", after < before, f"{before:.2f}s / {after:.2f}s")
check("under 4 seconds for 1,200 players", after < 4, f"{after:.2f}s")
check("the receiver has a 30-second limit", "statement_timeout=30s" in psql(
    "select array_to_string(proconfig, ',') from pg_proc where proname = 'record_snallabot_payload';"))
check("wrong types read as blank", psql(
    "select count(*) from player_history where age is null and cap_hit is null and dev_trait is null and is_on_ir is null;") == "24")
check("helpers keep their values", psql(
    """select concat_ws(',', import_int('{"a":5}', 'a'), import_int('{"a":-7}', 'a'), coalesce(import_int('{"a":"5"}', 'a')::text, 'null'),
       coalesce(import_int('{"a":1.5}', 'a')::text, 'null'), import_bool('{"a":true}', 'a'), coalesce(import_bool('{"a":1}', 'a')::text, 'null'));""")
    == "5,-7,null,null,t,null")
print(f"1,200 free agents: {before:.2f}s before, {after:.2f}s after")
print(f"{sum(results)} / {len(results)} " + ("PASS" if all(results) else "FAIL"))
sys.exit(0 if all(results) else 1)
