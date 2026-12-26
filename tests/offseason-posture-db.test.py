#!/usr/bin/env python3
"""Last season's record in the offseason (trade posture): database tests.

Runs against a SCRATCH Postgres 15+ server, never the live Supabase project.
Reproduces an offseason export with records reset to 0-0, then applies
20261226210000 and checks which record league_posture_inputs returns at each
stage of the year.

Usage (from the repo root):
    PGHOST=/tmp PGPORT=5544 PGUSER=postgres python3 tests/offseason-posture-db.test.py

Expected last line: N / N PASS
"""

import hashlib
import json
import os
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CAPTURE = os.path.join(ROOT, "docs", "roadmap", "v5", "capture-2026-11-21")
DB = "offseason_posture_test"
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


def apply(name):
    with open(os.path.join(ROOT, "supabase", "migrations", name), encoding="utf-8") as f:
        psql(f.read())


# ---------------------------------------------------------------- setup: everything before this migration
MIG = "20261226210000_offseason_posture_record.sql"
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


def standings(season, stage, week, games):
    """One standings export. games(i) -> (wins, losses, ties) for the i-th team."""
    st = json.loads(STANDINGS)
    for i, s in enumerate(st["teamStandingInfoList"]):
        w, l, t = games(i)
        s.update({"calendarYear": season, "stageIndex": stage, "weekIndex": week - 1,
                  "totalWins": w, "totalLosses": l, "totalTies": t})
    record("standings", json.dumps(st))
    close_burst()


def rows():
    out = psql(f"select team_id, wins, losses, ties, season, stage_index, week from league_posture_inputs('{LEAGUE}') order by team_id;", role="anon")
    return [r.split("|") for r in out.splitlines()]


def summary():
    """records:season/stage/week:last_season:record_season, each distinct value once."""
    return psql(f"""select string_agg(distinct concat_ws('-', wins, losses, ties), ',') || ' ' || string_agg(distinct concat_ws('/', season, stage_index, week), ',')
        || ' ' || string_agg(distinct last_season::text, ',') || ' ' || string_agg(distinct record_season::text, ',') || ' ' || count(*)
        from league_posture_inputs('{LEAGUE}');""", role="anon")


FINAL = lambda i: (12, 5, 0) if i % 2 == 0 else (4, 12, 1)
ZERO = lambda i: (0, 0, 0)

# ---------------------------------------------------------------- the problem
standings(2027, 1, 17, lambda i: (11, 5, 0) if i % 2 == 0 else (4, 11, 1))
standings(2027, 1, 18, FINAL)
standings(2027, 1, 20, FINAL)
in_season = rows()
check("in season: 32 teams, final records", len(in_season) == N and {tuple(r[1:4]) for r in in_season} == {("12", "5", "0"), ("4", "12", "1")}, in_season[:2])
standings(2027, 2, 1, ZERO)
check("before the fix: an offseason export at 0-0 loses every record (the bug)", {tuple(r[1:4]) for r in rows()} == {("0", "0", "0")})

# ---------------------------------------------------------------- the fix
apply(MIG)
R = "12-5-0,4-12-1"
check("offseason, records reset: last season's final records", summary() == f"{R} 2027/2/1 true 2027 {N}", summary())
check("each team keeps its own record", [r[:4] for r in rows()] == [r[:4] for r in in_season])
standings(2028, 3, 1, ZERO)
check("offseason, new league year: still last season's", summary() == f"{R} 2028/3/1 true 2027 {N}", summary())
standings(2028, 0, 2, lambda i: (1, 0, 0))
check("preseason: last season's, not preseason results; week kept for the fade", summary() == f"{R} 2028/0/2 true 2027 {N}", summary())
standings(2028, 1, 1, ZERO)
check("new season, week 1: this season's 0-0", summary() == f"0-0-0 2028/1/1 false 2028 {N}", summary())
standings(2028, 1, 9, lambda i: (5, 3, 0))
check("new season, week 9: this season's record", summary() == f"5-3-0 2028/1/9 false 2028 {N}", summary())
standings(2028, 1, 24, ZERO)
check("a 0-0 record late in the year, still labelled regular season: the last real record", summary() == f"5-3-0 2028/1/24 true 2028 {N}", summary())
standings(2028, 2, 1, lambda i: (5, 3, 0))
check("offseason, records not reset: the same final records", summary() == f"5-3-0 2028/2/1 true 2028 {N}", summary())
standings(2030, 2, 1, ZERO)
check("a record two seasons old is not used", summary() == f"0-0-0 2030/2/1 false 2030 {N}", summary())

# ---------------------------------------------------------------- the commissioner's current export
psql(f"update leagues set current_snapshot_id = (select snapshot_id from team_history where season = 2027 and stage_index = 1 and week = 17 limit 1) where id = '{LEAGUE_ID}';")
check("an earlier export marked current: its own records, nothing from later", summary() == f"11-5-0,4-11-1 2027/1/17 false 2027 {N}", summary())
psql(f"update leagues set current_snapshot_id = (select snapshot_id from team_history where season = 2027 and stage_index = 2 limit 1) where id = '{LEAGUE_ID}';")
check("an offseason export marked current: the records before it", summary() == f"{R} 2027/2/1 true 2027 {N}", summary())
psql(f"update leagues set current_snapshot_id = null where id = '{LEAGUE_ID}';")

check("unknown league: nothing", psql("select count(*) from league_posture_inputs('Nope');", role="anon") == "0")
check("stored exports unchanged", psql("select count(*) from team_history;") == str(11 * N), psql("select count(*) from team_history;"))

passed = sum(results)
print(f"{passed} / {len(results)} PASS" if passed == len(results) else f"{passed} / {len(results)} PASS, {len(results) - passed} FAIL")
sys.exit(0 if passed == len(results) else 1)
