#!/usr/bin/env python3
"""An export sent more than once: every reader uses each player's newest row. Database tests.

Runs against a SCRATCH Postgres 15+ server, never the live Supabase project.

Usage (from the repo root):
    PGHOST=/tmp PGPORT=5544 PGUSER=postgres python3 tests/latest-player-rows-db.test.py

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
MIG = "20270102020000_latest_player_rows.sql"
DB = "latest_rows_test"
LEAGUE, SECRET = "Test League", "test-secret"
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


def sha(t):
    return hashlib.sha256(t.encode("utf-8")).hexdigest()


def apply(name):
    with open(os.path.join(MIGRATIONS, name), encoding="utf-8") as f:
        psql(f.read())


def record(route, body):
    psql(f"select 1 from record_snallabot_payload('{sha(SECRET)}', 'pc', 5481323, '{route}', $snb${body}$snb$::jsonb, '{sha(body)}', {len(body.encode())});", role="service_role")


def read(name):
    with open(os.path.join(CAPTURE, name), encoding="utf-8") as f:
        return f.read()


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
record("leagueteams", read("leagueteams.json"))
psql(f"select * from owner_load_teams('{LEAGUE}');")
EXT = {t["abbrName"]: t["teamId"] for t in json.loads(read("leagueteams.json"))["leagueTeamInfoList"]}
team = lambda a: psql(f"select id from league_teams where abbreviation = '{a}';")
KC, DET = team("KC"), team("DET")
psql(f"update league_teams set controlled_by = case when id = '{KC}' then 'USER' else 'CPU' end;")

P = {1: ("Cut", "Player", "WR"), 2: ("Staying", "Man", "QB"), 3: ("Moved", "Guy", "CB"), 4: ("Free", "Agent", "HB"), 5: ("Detroit", "Kid", "TE")}


def player(r, ovr=80):
    f, l, pos = P[r]
    return {"rosterId": r, "firstName": f, "lastName": l, "position": pos, "playerBestOvr": ovr, "age": 25, "capHit": 500,
            "contractYearsLeft": 2, "yearsPro": 3, "devTrait": 0, "isActive": True}


def roster(abbr, ids, ovr=80):
    record(f"team/{EXT[abbr]}/roster", json.dumps({"success": True, "rosterInfoList": [dict(player(r, ovr), teamId=EXT[abbr]) for r in ids]}))


def free(ids):
    record("freeagents/roster", json.dumps({"success": True, "rosterInfoList": [dict(player(r), teamId=0, isFreeAgent=True) for r in ids]}))


def picker(t):
    return psql(f"select coalesce(string_agg(full_name || ' ' || ovr, ',' order by full_name), '-') from league_roster_players('{LEAGUE}', '{t}');", role="anon")


def moves(snap):
    return psql(f"select coalesce(string_agg(player || ':' || coalesce(from_team, 'FA') || '>' || coalesce(to_team, 'FA') || ':' || status, ',' order by player), '-') from roster_moves where to_snapshot_id = '{snap}';")


newest = lambda: psql("select id from import_snapshots order by first_received_at desc limit 1;")
counts = lambda s: psql(f"select players || ',' || free_agents from commissioner_snapshots('{L}') where snapshot_id = '{s}';", role="service_role")
close = lambda: psql("update import_snapshots set first_received_at = first_received_at - interval '1 hour', last_received_at = last_received_at - interval '1 hour';")

# Export 1, sent once.
record("standings", read("standings.json"))
roster("KC", [1, 2, 3])
roster("DET", [5])
free([4])
E1 = newest()
before = (picker(KC), picker(DET), counts(E1))
# Export 2, sent twice: between sends KC cut one player and another moved to DET; the free agent signed with KC.
close()
record("standings", read("standings.json") + " ")
roster("KC", [1, 2, 3], 81)
roster("DET", [5], 81)
free([4])
roster("KC", [2, 4], 82)
roster("DET", [3, 5], 82)
free([1])
E2 = newest()
check("(the problem: the cut and moved players were still on KC)", E1 != E2 and "Cut Player" in picker(KC) and "Moved Guy" in picker(KC), picker(KC))
check("(... counts were too high, and the cut was missed)", counts(E2) == "8,2" and "Cut Player" not in moves(E2), counts(E2) + " " + moves(E2))
rows = psql("select count(*) from player_history;")

apply(MIG)
apply(MIG)
check("no player row is deleted", psql("select count(*) from player_history;") == rows)
check("picker: the team as it is now, with the newest ratings", picker(KC) == "Free Agent 82,Staying Man 82" and picker(DET) == "Detroit Kid 82,Moved Guy 82", picker(KC) + " | " + picker(DET))
check("counts: each player once", counts(E2) == "4,1", counts(E2))
check("League activity: the cut, the signing and the move", moves(E2) == "Cut Player:KC>FA:RELEASE,Free Agent:FA>KC:SIGNING,Moved Guy:KC>DET:NOT LOGGED", moves(E2))
psql(f"update leagues set current_snapshot_id = '{E1}';")
check("an export sent once is unchanged", (picker(KC), picker(DET), counts(E1)) == before, (picker(KC), picker(DET), counts(E1)))
psql(f"update leagues set current_snapshot_id = '{E2}';")

cap = lambda r, t, **k: psql(f"select commissioner_set_captain('{L}', '{t}', 'DEFENSE', {r}, null, 'Commish');", role="service_role", **k)
bad, err = cap(3, KC, expect_error=True)
check("captain: a player who just left can't be chosen", bad and "isn't on this team" in err, err)
m = lambda t, name: psql(f"select coalesce((select match_status from ledger_match_on_team('{E2}', '{t}', '{name}', null, null, null)), '-');")
check("trade matching: on his new team, not the old one", m(DET, "Moved Guy") == "EXACT" and m(KC, "Moved Guy") == "-")
fit = psql(f"select contract_curve_fit('{E2}', '{{\"L\": 0, \"U\": 3, \"k\": 0.15, \"m\": 82}}'::jsonb) #>> '{{fitted_from,players}}';")
check("contract curve: each rostered player once", fit == "4", fit)
for role in ("anon", "authenticated"):
    bad, err = psql(f"select * from snapshot_players('{E2}');", role=role, expect_error=True)
    check(f"{role} can't read the rows directly", bad and "permission denied" in err, err)

print(f"{sum(results)} / {len(results)} " + ("PASS" if all(results) else "FAIL"))
sys.exit(0 if all(results) else 1)
