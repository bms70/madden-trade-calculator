#!/usr/bin/env python3
"""Automatic draft rollover off by default, and draft pick numbers: database tests.

Runs against a SCRATCH Postgres 15+ server, never the live Supabase project.
Reproduces the early rollover (Madden labels this season's rookies with next
year), then applies 20261226190000 and checks that nothing rolls over by
itself, that Draft complete and the curve refit still work, and that
draft_pick is stored and backfilled.

Usage (from the repo root):
    PGHOST=/tmp PGPORT=5544 PGUSER=postgres python3 tests/manual-draft-rollover-db.test.py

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
DB = "manual_rollover_test"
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


def close_burst():
    psql("update import_snapshots set last_received_at = now() - interval '11 minutes' where status = 'RECEIVING';")


POSITIONS = ["QB", "HB", "WR", "TE", "LT", "LG", "C", "RG", "RT", "LEDG", "REDG", "DT", "MIKE", "WILL", "SAM",
             "CB", "FS", "SS", "K", "P", "FB"]


def roster(team, n, rng, base_id, rookies, rookie_year, first_pick=0):
    out = []
    for i in range(n):
        pos = POSITIONS[(base_id + i) % len(POSITIONS)]
        rookie = i < rookies
        out.append({"rosterId": base_id + i, "teamId": team, "firstName": "P", "lastName": f"{base_id + i}",
                    "position": pos, "playerBestOvr": rng.randint(60, 95), "age": 22 if rookie else 26, "devTrait": 0,
                    "capHit": rng.randint(80, 3000), "contractYearsLeft": 2, "yearsPro": 0 if rookie else 4,
                    "contractLength": 3, "contractSalary": 1000000, "contractBonus": 0, "injuryRating": 90,
                    "rookieYear": rookie_year if rookie else rookie_year - 4,
                    "draftRound": (i % 7) + 2 if rookie else 64,
                    "draftPick": first_pick + 2 if rookie else 0,
                    "isOnPracticeSquad": False, "isOnIR": False, "isFreeAgent": False})
    return out


def export(season, rookies_per_team, seed, rookie_year):
    """A complete export: every roster, standings for the season, teams, free agents."""
    rng = random.Random(seed)
    for idx, t in enumerate(TEAM_IDS):
        record(f"team/{t}/roster", json.dumps({"rosterInfoList": roster(t, 25, rng, 1000 + idx * 100, rookies_per_team, rookie_year, idx), "success": True}))
    st = json.loads(STANDINGS)
    for s in st["teamStandingInfoList"]:
        s["calendarYear"] = season
    record("standings", json.dumps(st))
    record("leagueteams", LEAGUETEAMS)
    record("freeagents/roster", json.dumps({"rosterInfoList": roster(0, 1, rng, 9000, 1, rookie_year, 4), "success": True}))
    close_burst()


def one(sql, role=None):
    return psql(sql, role=role)


def draft_year():
    return int(psql(f"select current_draft_year from leagues where id = '{LEAGUE_ID}';"))


def open_everything():
    """Every screen that used to run the automatic rollover."""
    psql(f"select count(*) from league_contract_curve('{LEAGUE}');", role="anon")
    psql(f"select commissioner_league_status('{LEAGUE_ID}');", role="service_role")
    psql(f"select count(*) from owner_web_leagues('{T}');", role="service_role")


def apply(name):
    with open(os.path.join(ROOT, "supabase", "migrations", name), encoding="utf-8") as f:
        psql(f.read())


# ---------------------------------------------------------------- setup: everything before this migration
MIG = "20261226190000_manual_draft_rollover_and_pick_number.sql"
psql(f"drop database if exists {DB};", db="postgres")
psql(f"create database {DB};", db="postgres")
psql("""
do $$ begin
  if not exists (select from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
end $$;""")
migrations = sorted(os.listdir(os.path.join(ROOT, "supabase", "migrations")))
check("migration present", MIG in migrations)
for m in migrations:
    if m < MIG:
        apply(m)

psql("select * from owner_set_github_user('123456', 'owner-login');")
T = sha("tok")
psql(f"select owner_session_start('{T}', '123456', 'owner-login', 'x');", role="service_role")
created = json.loads(psql(f"select owner_web_action('{T}', 'CREATE_LEAGUE', null, {q(json.dumps({'name': LEAGUE}))}::jsonb);", role="service_role"))
LEAGUE_ID, SECRET = created["league_id"], created["import_secret"]
with open(os.path.join(CAPTURE, "leagueteams.json"), encoding="utf-8") as f:
    LEAGUETEAMS = f.read()
with open(os.path.join(CAPTURE, "standings.json"), encoding="utf-8") as f:
    STANDINGS = f.read()
TEAM_IDS = [t["teamId"] for t in json.loads(LEAGUETEAMS)["leagueTeamInfoList"]]
N = len(TEAM_IDS)
record("leagueteams", LEAGUETEAMS)
psql(f"select owner_web_action('{T}', 'LOAD_TEAMS', '{LEAGUE_ID}', '{{}}'::jsonb);", role="service_role")
psql(f"select owner_web_action('{T}', 'SETUP_PICKS', '{LEAGUE_ID}', '{{\"draft_year\": 2028}}'::jsonb);", role="service_role")
close_burst()

# ---------------------------------------------------------------- the problem: this season's rookies carry next year's label
export(2027, 7, 1, 2028)
check("in season: not due, only because the season is still 2027", one(f"select draft_rollover_due('{LEAGUE_ID}');", "service_role") == "f")
export(2028, 7, 2, 2028)
check("before the fix: the new league year alone makes the rollover due (the bug)", one(f"select draft_rollover_due('{LEAGUE_ID}');", "service_role") == "t")
rows_before = one("select count(*) from player_history;")

# ---------------------------------------------------------------- the fix
apply(MIG)
check("off for every existing league", one("select bool_or(auto_draft_rollover) from leagues;") == "f")
check("after the fix: not due, so no hint", one(f"select draft_rollover_due('{LEAGUE_ID}');", "service_role") == "f")
open_everything()
check("no screen rolls the draft over", draft_year() == 2028 and one("select count(*) from audit_events where action = 'DRAFT_COMPLETED';") == "0")
check("all 2028 picks still active", one(f"select count(*) from draft_picks where draft_year = 2028 and status = 'ACTIVE';") == str(7 * N))

# ---------------------------------------------------------------- draft pick number
check("backfill: no rows added or removed", one("select count(*) from player_history;") == rows_before)
check("backfill: every stored export filled", one("select count(*) from player_history where draft_pick is null;") == "0")
check("backfill: the exported numbers, as exported", one("""
    select count(*) from player_history h join import_payloads p on p.id = h.payload_id
    cross join lateral jsonb_array_elements(p.body -> 'rosterInfoList') e
    where (e ->> 'rosterId')::bigint = h.roster_id
      and ((e ->> 'draftPick')::integer is distinct from h.draft_pick or (e ->> 'draftRound')::integer is distinct from h.draft_round);""") == "0")
export(2028, 7, 3, 2028)
SNAP = one(f"select id from import_snapshots where league_id = '{LEAGUE_ID}' order by first_received_at desc limit 1;")
check("new exports store the pick number", one(f"select count(*) || ',' || count(draft_pick) || ',' || max(draft_pick) from player_history where snapshot_id = '{SNAP}' and team_id is not null;") == f"{25 * N},{25 * N},{N + 1}")
check("free agents too", one(f"select draft_round || ',' || draft_pick from player_history where snapshot_id = '{SNAP}' and team_id is null;") == "2,6")
check("no failed payloads", one("select count(*) from import_payloads where history_status = 'FAILED';") == "0")

# ---------------------------------------------------------------- Draft complete still does the job
psql(f"select * from commissioner_draft_complete('{LEAGUE_ID}', 2028, 'Commish');", role="service_role")
check("Draft complete: 2028 -> 2029, 2028 picks used, 2031 created", draft_year() == 2029 and one(
    "select count(*) filter (where draft_year = 2028 and status = 'USED') || ',' || count(*) filter (where draft_year = 2031 and status = 'ACTIVE') from draft_picks;") == f"{7 * N},{7 * N}")
open_everything()
check("the contract curve waits for a new export", one("select count(*) from contract_curves where is_current and method = 'AUTO';") == "0")
export(2028, 7, 4, 2029)
SNAP = one(f"select id from import_snapshots where league_id = '{LEAGUE_ID}' order by first_received_at desc limit 1;")
open_everything()
check("then refits from it", one(f"select count(*) from contract_curves where is_current and method = 'AUTO' and source_snapshot_id = '{SNAP}';") == "1")
check("one Draft complete in the audit log", one("select count(*) from audit_events where action = 'DRAFT_COMPLETED';") == "1")

# ---------------------------------------------------------------- access and the switch
denied, _ = psql("select auto_draft_rollover from leagues;", role="anon", expect_error=True)
denied2, _ = psql(f"select * from draft_rollover_signal('{LEAGUE_ID}');", role="anon", expect_error=True)
denied3, _ = psql("select build_payload_history(gen_random_uuid());", role="anon", expect_error=True)
check("not readable or callable by members", denied and denied2 and denied3)
psql(f"update leagues set auto_draft_rollover = true where id = '{LEAGUE_ID}';")
export(2029, 7, 5, 2029)
check("the switch turns the old behavior back on", one(f"select draft_rollover_due('{LEAGUE_ID}');", "service_role") == "t")

print(f"{sum(results)} / {len(results)} PASS")
sys.exit(0 if all(results) else 1)
