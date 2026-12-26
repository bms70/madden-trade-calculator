#!/usr/bin/env python3
"""Contract curve refit method: database tests.

Runs against a SCRATCH Postgres 15+ server, never the live Supabase project.
Loads an export with injured-reserve and practice-squad players, shows the old
refit left injured reserve out, then applies 20261226220000 and checks that
the fit, the shape fit, Owner mode's Compare and Refit, and the automatic
refit after Draft complete all use roster and injured-reserve players with
the sample standard deviation.

Usage (from the repo root):
    PGHOST=/tmp PGPORT=5544 PGUSER=postgres python3 tests/contract-curve-refit-db.test.py

Expected last line: N / N PASS
"""

import hashlib
import json
import math
import os
import random
import statistics
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CAPTURE = os.path.join(ROOT, "docs", "roadmap", "v5", "capture-2026-11-21")
DB = "contract_curve_refit_test"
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


def new_burst():
    psql("update import_snapshots set last_received_at = now() - interval '11 minutes' where status = 'RECEIVING';")


SHAPE = {"L": -0.02317, "U": 3.46316, "k": 0.15105, "m": 82.85135}
POSITIONS = ["QB", "HB", "WR", "TE", "LT", "LG", "C", "RG", "RT", "LEDG", "REDG", "DT", "MIKE", "WILL", "SAM",
             "CB", "FS", "SS", "K", "P", "LS", "FB"]


def roster(team, n, rng, base_id, offsets):
    """n players for one team: player 0 is on injured reserve at 4x the usual
    pay, player 1 is on the practice squad at 1/8 of it, the rest are on the
    roster. Cap hits follow the S-curve times e^(offset + noise)."""
    out = []
    for i in range(n):
        pos = POSITIONS[(base_id + i) % len(POSITIONS)]
        ovr = rng.randint(60, 95)
        rookie = rng.random() < 0.15
        s = SHAPE["L"] + (SHAPE["U"] - SHAPE["L"]) / (1 + math.exp(-SHAPE["k"] * (ovr - SHAPE["m"])))
        cap = math.exp(s + offsets.get(pos, 0) + rng.gauss(0, 0.4)) * (4 if i == 0 else 0.125 if i == 1 else 1)
        out.append({"rosterId": base_id + i, "teamId": team, "firstName": "P", "lastName": f"{base_id + i}",
                    "position": pos, "playerBestOvr": ovr, "age": 25, "devTrait": 0,
                    "capHit": max(1, round(cap * 100)), "contractYearsLeft": 2, "yearsPro": 0 if rookie else 3,
                    "contractLength": 3, "contractSalary": 1000000, "contractBonus": 0, "injuryRating": 90,
                    "isOnPracticeSquad": i == 1, "isOnIR": i == 0, "isFreeAgent": False})
    return out


def full_export(offsets, seed):
    rng = random.Random(seed)
    for idx, t in enumerate(TEAM_IDS):
        record(f"team/{t}/roster", json.dumps({"rosterInfoList": roster(t, 25, rng, 1000 + idx * 100, offsets), "success": True}))
    record("standings", STANDINGS)
    record("leagueteams", LEAGUETEAMS)
    record("freeagents/roster", json.dumps({"rosterInfoList": [], "success": True}))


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
MIG = "20261226220000_contract_curve_refit_method.sql"
check("migration present", MIG in migrations)


def apply(name):
    with open(os.path.join(ROOT, "supabase", "migrations", name), encoding="utf-8") as f:
        psql(f.read())


for m in migrations:
    if m < MIG:
        apply(m)

with open(os.path.join(ROOT, "docs", "roadmap", "v5", "sql", "connect-snallabot.sql"), encoding="utf-8") as f:
    LEAGUE_ID, SECRET = psql(f.read().replace("extensions.", "").replace("<LEAGUE NAME>", LEAGUE)).split("|")
with open(os.path.join(CAPTURE, "leagueteams.json"), encoding="utf-8") as f:
    LEAGUETEAMS = f.read()
with open(os.path.join(CAPTURE, "standings.json"), encoding="utf-8") as f:
    STANDINGS = f.read()
TEAM_IDS = [t["teamId"] for t in json.loads(LEAGUETEAMS)["leagueTeamInfoList"]]
TEAMS = len(TEAM_IDS)
OFFSETS = {"QB": 0.5, "WR": -0.3, "LS": 0.4, "FS": -0.5, "SS": -0.5}
full_export(OFFSETS, 1)
new_burst()
SNAP = psql(f"select id from import_snapshots where league_id = '{LEAGUE_ID}' and season is not null order by first_received_at desc limit 1;")
SEASON, WEEK = psql(f"select season || '|' || week from import_snapshots where id = '{SNAP}';").split("|")
SHAPE_SQL = f"{q(json.dumps(SHAPE))}::jsonb"


def fit(extra="", snap=None):
    return json.loads(psql(f"select contract_curve_fit('{snap or SNAP}', {SHAPE_SQL}{extra});"))


def by_hand(statuses, snap=None):
    """Group sizes, offsets and spreads worked out in Python from the stored players."""
    rows = psql("select v5_position(position) || '|' || case when years_pro = 0 then 'rookie' else 'veteran' end, ovr, cap_hit "
                f"from player_history h where snapshot_id = '{snap or SNAP}' and cap_hit > 0 and v5_position(position) is not null "
                f"and player_status(team_id, is_free_agent, is_on_ir, is_on_practice_squad) in ({statuses});").splitlines()
    groups = {}
    for row in rows:
        pos, grp, ovr, cap = row.split("|")
        s = SHAPE["L"] + (SHAPE["U"] - SHAPE["L"]) / (1 + math.exp(-SHAPE["k"] * (float(ovr) - SHAPE["m"])))
        groups.setdefault(f"{pos}|{grp}", []).append(math.log(float(cap) / 100) - s)
    return {g: (len(r), statistics.fmean(r), max(0.3, statistics.stdev(r) if len(r) > 1 else 0)) for g, r in groups.items()}


def same(fitted, hand):
    return set(fitted["groups"]) == set(hand) and all(
        fitted["groups"][g]["n"] == n and abs(fitted["groups"][g]["offset"] - o) < 0.0001
        and abs(fitted["groups"][g]["spread"] - sd) < 0.0001 for g, (n, o, sd) in hand.items())


def grants():
    return psql("select string_agg(p.proname || ':' || coalesce(p.proacl::text, 'default'), ' ' order by p.proname) from pg_proc p "
                "where p.proname in ('contract_curve_fit', 'fit_contract_curve_shape', 'owner_contract_curve_check');")


# ---------------------------------------------------------------- before
check("export: one IR and one practice-squad player per team",
      psql(f"select count(*) filter (where is_on_ir) || ',' || count(*) filter (where is_on_practice_squad) from player_history where snapshot_id = '{SNAP}';")
      == f"{TEAMS},{TEAMS}")
before = fit()
check("before: injured reserve was left out", before["fitted_from"]["players"] == TEAMS * 23, before["fitted_from"])
check("before: spreads were narrower than the sample standard deviation",
      any(g["spread"] < g["sd_sample"] for g in before["groups"].values()))
curve_before = psql(f"select id || curve::text from contract_curves where league_id = '{LEAGUE_ID}' and is_current;")
grants_before = grants()

apply(MIG)

# ---------------------------------------------------------------- after
check("applying it refits nothing: the current curve is untouched",
      psql(f"select id || curve::text from contract_curves where league_id = '{LEAGUE_ID}' and is_current;") == curve_before)
check("grants unchanged", grants() == grants_before, grants())
after = fit()
check("fit: roster and injured reserve, no practice squad", after["fitted_from"]["players"] == TEAMS * 24, after["fitted_from"])
check("fit: sizes, offsets and spreads match a fit worked out by hand", same(after, by_hand("'ROSTER', 'IR'")))
check("fit: spread is the sample standard deviation, never under 0.3",
      all(abs(g["spread"] - max(0.3, g["sd_sample"])) < 1e-9 for g in after["groups"].values()))
check("fit: the shape is held", after["shape"] == SHAPE)
only = fit(", array['ROSTER']")
check("fit: another status list can still be passed", only["fitted_from"]["players"] == TEAMS * 23 and same(only, by_hand("'ROSTER'")))

one = psql(f"select ctid from player_history where snapshot_id = '{SNAP}' and position = 'FB' and years_pro = 0 order by ctid limit 1;")
if one:
    lone = psql("begin; "
                f"delete from player_history where snapshot_id = '{SNAP}' and position = 'FB' and years_pro = 0 and ctid <> '{one}'; "
                f"select contract_curve_fit('{SNAP}', {SHAPE_SQL}) #>> '{{groups,FB|rookie}}'; rollback;")
    lone = json.loads(lone)
    check("fit: a group of one player gets a spread of 0.3", lone["n"] == 1 and lone["spread"] == 0.3, lone)
else:
    check("fit: a group of one player gets a spread of 0.3", False, "no FB rookie in the test export")

shape = json.loads(psql(f"begin; select fit_contract_curve_shape('{SNAP}', {SHAPE_SQL}); rollback;"))
check("shape fit: roster and injured reserve too", shape["fit"]["players"] == TEAMS * 24, shape["fit"])

rows = psql(f"select grp, n_fit, spread_fit from owner_contract_curve_check('{LEAGUE}', {SEASON}, {WEEK}) where n_fit is not null;").splitlines()
# The group itself holds a bar ("QB|veteran"), so split from the right.
compared = {r.rsplit("|", 2)[0]: (int(r.rsplit("|", 2)[1]), float(r.rsplit("|", 2)[2])) for r in rows}
check("Compare: shows what a refit would give",
      compared == {g: (v["n"], v["spread"]) for g, v in after["groups"].items()})
new_id = psql(f"select owner_refit_contract_curve('{LEAGUE}', {SEASON}, {WEEK});")
stored = json.loads(psql(f"select curve from contract_curves where id = '{new_id}';"))
check("Owner refit: stores the same fit", stored["groups"] == after["groups"] and stored["fitted_from"]["players"] == TEAMS * 24)
again = psql("select count(*) from owner_contract_curve_check("
             f"'{LEAGUE}', {SEASON}, {WEEK}) where n_now is distinct from n_fit or offset_now <> offset_fit or spread_now <> spread_fit;")
check("Compare after a refit of the same export: no differences", again == "0", again)

psql("insert into audit_events (trade_id, trade_number, action, administrator_name, league_id, actor_role) "
     f"values (null, null, 'DRAFT_COMPLETED', 'Commish', '{LEAGUE_ID}', 'COMMISSIONER');")
new_burst()
full_export(OFFSETS, 2)
new_burst()
auto = json.loads(psql(f"select jsonb_build_object('method', method, 'curve', curve) from league_contract_curve('{LEAGUE}');", role="anon"))
snap2 = psql(f"select source_snapshot_id from contract_curves where league_id = '{LEAGUE_ID}' and is_current;")
check("automatic refit after Draft complete: same method",
      auto["method"] == "AUTO" and snap2 != SNAP and same(auto["curve"], by_hand("'ROSTER', 'IR'", snap2)), auto["method"])

for fn in ("contract_curve_fit(null, '{}')", "fit_contract_curve_shape(null, '{}')", "owner_contract_curve_check('x', 1, 1)"):
    refused = all(psql(f"select * from {fn};", role=r, expect_error=True)[0]
                  and "permission denied" in psql(f"select * from {fn};", role=r, expect_error=True)[1]
                  for r in ("anon", "authenticated", "service_role"))
    check(f"refused to the browser and functions: {fn.split('(')[0]}", refused)

print(f"\n{sum(results)} / {len(results)} {'PASS' if all(results) else 'FAIL'}")
sys.exit(0 if all(results) else 1)
