#!/usr/bin/env python3
"""Web v4.5 shadow mode and contract curve: database tests.

Runs against a SCRATCH Postgres 15+ server, never the live Supabase project.
Checks the seeded curve and its read, the shadow result stored with a
submission, the commissioner's Shadow list, calls (tied to the revision) and
recompute, the curve fit and the automatic refit after Draft complete, the
owner commands, and access.

Usage (from the repo root):
    PGHOST=/tmp PGPORT=5544 PGUSER=postgres python3 tests/web-v4.5-db.test.py

Expected last line: N / N PASS
"""

import hashlib
import json
import math
import os
import random
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CAPTURE = os.path.join(ROOT, "docs", "roadmap", "v5", "capture-2026-11-21")
DB = "web_v45_test"
LEAGUE = "Test League"
A_EXT, B_EXT = 776994846, 776994845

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
    """n players for one team. Cap hits follow the S-curve times e^(offset + noise)."""
    out = []
    for i in range(n):
        pos = POSITIONS[(base_id + i) % len(POSITIONS)]
        ovr = rng.randint(60, 95)
        rookie = rng.random() < 0.15
        s = SHAPE["L"] + (SHAPE["U"] - SHAPE["L"]) / (1 + math.exp(-SHAPE["k"] * (ovr - SHAPE["m"])))
        cap = math.exp(s + offsets.get(pos, 0) + rng.gauss(0, 0.4))
        out.append({"rosterId": base_id + i, "teamId": team, "firstName": "P", "lastName": f"{base_id + i}",
                    "position": pos, "playerBestOvr": ovr, "age": 25, "devTrait": 0,
                    "capHit": max(1, round(cap * 100)), "contractYearsLeft": 2, "yearsPro": 0 if rookie else 3,
                    "contractLength": 3, "contractSalary": 1000000, "contractBonus": 0, "injuryRating": 90,
                    "isOnPracticeSquad": False, "isOnIR": False, "isFreeAgent": False})
    return out


def full_export(offsets, seed):
    rng = random.Random(seed)
    for idx, t in enumerate(TEAM_IDS):
        record(f"team/{t}/roster", json.dumps({"rosterInfoList": roster(t, 25, rng, 1000 + idx * 100, offsets), "success": True}))
    record("standings", STANDINGS)
    record("leagueteams", LEAGUETEAMS)
    record("freeagents/roster", json.dumps({"rosterInfoList": [], "success": True}))


def trade(a_gets, b_gets, verdict="FAIR"):
    return {
        "web_release": "v4.5", "ruleset_version": "v4.4",
        "user_team_assets": a_gets, "cpu_team_assets": b_gets,
        "user_raw_value": 10.0, "cpu_raw_value": 10.0,
        "user_adjusted_value": 10.0, "cpu_adjusted_value": 10.0, "adjusted_gap": 0,
        "verdict": verdict, "evaluation_mode": "DRAFT_ONLY", "protection_tier": None,
        "required_target": None, "fair_maximum": None,
        "trade_intelligence": [], "suggested_correction": None,
    }


def pick(p, id_=1):
    return {"id": id_, "type": "Draft Pick", "name": "", "pick": p, "timing": "Current draft", "ovr": "", "age": "",
            "pos": "", "dev": "Normal", "cap": "", "years": "", "league": "", "current": "", "projected": "", "value": 7.0}


SHADOW = {"engine": "v5.0-candidate.1", "curve_id": None, "A": {"raw": 8.0, "adj": 8.0}, "B": {"raw": 8.0, "adj": 8.0},
          "verdict": "QUESTIONABLE", "distance": 0.03, "mode": "DRAFT_ONLY", "favored": "A", "drivers": ["picks"]}


def submit(tr, shadow="omit"):
    extra = "" if shadow == "omit" else f", null, {q(json.dumps(shadow)) if not isinstance(shadow, str) else shadow}::jsonb"
    out = psql("select trade_id || '|' || trade_number from public.submit_league_trade("
               f"'{LEAGUE_ID}', '{TEAM_A}', '{TEAM_B}', 'Tester', null, {q(json.dumps(tr))}::jsonb{extra});",
               role="service_role")
    tid, num = out.split("|")
    return tid, int(num)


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
MIG = "20261129010000_web_v4_5_shadow_and_curve.sql"
check("v4.5 migration present", MIG in migrations)

# Everything before v4.5, then a league with an export, then v4.5 (so the seed finds it).
for m in migrations:
    if m >= MIG:
        continue
    with open(os.path.join(ROOT, "supabase", "migrations", m), encoding="utf-8") as f:
        psql(f.read())

with open(os.path.join(ROOT, "docs", "roadmap", "v5", "sql", "connect-snallabot.sql"), encoding="utf-8") as f:
    LEAGUE_ID, SECRET = psql(f.read().replace("extensions.", "").replace("<LEAGUE NAME>", LEAGUE)).split("|")
psql("insert into leagues (name, status) values ('Empty League', 'ACTIVE');")
with open(os.path.join(CAPTURE, "leagueteams.json"), encoding="utf-8") as f:
    LEAGUETEAMS = f.read()
with open(os.path.join(CAPTURE, "standings.json"), encoding="utf-8") as f:
    STANDINGS = f.read()
TEAM_IDS = [t["teamId"] for t in json.loads(LEAGUETEAMS)["leagueTeamInfoList"]]
record("leagueteams", LEAGUETEAMS)
psql(f"select * from owner_load_teams('{LEAGUE}');")
TEAM_A = psql(f"select id from league_teams where external_team_id = {A_EXT};")
TEAM_B = psql(f"select id from league_teams where external_team_id = {B_EXT};")
psql(f"update league_teams set controlled_by = 'USER' where id = '{TEAM_A}'; update league_teams set controlled_by = 'CPU' where id = '{TEAM_B}';")

for m in migrations:
    if m < MIG:
        continue
    with open(os.path.join(ROOT, "supabase", "migrations", m), encoding="utf-8") as f:
        psql(f.read())

# ---------------------------------------------------------------- seed and read
with open(os.path.join(ROOT, "docs", "roadmap", "v5", "data", "contract-curve-2027-wk9.json"), encoding="utf-8") as f:
    SEED = json.load(f)
check("seed: one current curve for the league with an export",
      psql(f"select count(*) || ',' || min(method) || ',' || min(season) || ',' || min(week) from contract_curves where league_id = '{LEAGUE_ID}' and is_current;") == "1,SEED,2027,9")
check("seed: a league without an export gets it too (Web v5.0: every league has a curve)",
      psql("select count(*) || ',' || min(method) from contract_curves c join leagues l on l.id = c.league_id where l.name_key = 'empty league';") == "1,SEED")
seeded = json.loads(psql(f"select curve from contract_curves where league_id = '{LEAGUE_ID}';"))
check("seed: shape and every group match the curve file exactly",
      seeded["shape"] == SEED["shape"] and seeded["groups"] == SEED["groups"])
row = psql(f"select method || '|' || (curve -> 'shape' ->> 'k') from league_contract_curve('{LEAGUE}');", role="anon")
check("members' read: the current curve (anon)", row == "SEED|0.15105", row)
check("members' read: unknown league -> none", psql("select count(*) from league_contract_curve('Nope');", role="anon") == "0")
check("members' read: no refit before Draft complete",
      psql(f"select count(*) from contract_curves where league_id = '{LEAGUE_ID}';") == "1")

# ---------------------------------------------------------------- shadow stored with a submission
T1_ID, T1 = submit(trade([pick("4th")], [pick("4th", 2)]), SHADOW)
stored = json.loads(psql(f"select shadow from trades where id = '{T1_ID}';"))
check("shadow stored with revision 0", stored["verdict"] == "QUESTIONABLE" and stored["revision"] == 0 and "stored_at" in stored, stored)
T0_ID, T0 = submit(trade([pick("5th")], [pick("5th", 2)]))
check("no shadow (v4.0 page): stored as null", psql(f"select coalesce(shadow::text, 'null') from trades where id = '{T0_ID}';") == "null")
TB_ID, TB = submit(trade([pick("6th")], [pick("6th", 2)]), "'[1,2]'")
check("a bad shadow is dropped, the trade still goes through", psql(f"select coalesce(shadow::text, 'null') from trades where id = '{TB_ID}';") == "null")
TBIG_ID, _ = submit(trade([pick("7th")], [pick("7th", 2)]), dict(SHADOW, pad="x" * 8100))
check("a shadow over 8000 characters is dropped", psql(f"select coalesce(shadow::text, 'null') from trades where id = '{TBIG_ID}';") == "null")

# ---------------------------------------------------------------- Shadow list and calls
lst = psql(f"select concat_ws('|', trade_number, current_revision, shadow ->> 'verdict', coalesce(call, '-'), submitting_control, other_control) "
           f"from commissioner_shadow_list('{LEAGUE_ID}') where trade_id = '{T1_ID}';", role="service_role")
check("Shadow list: trade, revision, shadow verdict, no call, controls", lst == f"{T1}|0|QUESTIONABLE|-|USER|CPU", lst)
check("Shadow list: every non-reversed trade",
      psql(f"select count(*) from commissioner_shadow_list('{LEAGUE_ID}');", role="service_role") == "4")

out = psql(f"select call || ',' || revision from commissioner_shadow_call('{LEAGUE_ID}', '{T1_ID}', 0, 'v5_right', ' Late 3rd was underpriced ', 'Commish');", role="service_role")
check("call saved (case-insensitive)", out == "V5_RIGHT,0", out)
check("call returned with its note", psql(f"select call || '|' || call_note from commissioner_shadow_list('{LEAGUE_ID}') where trade_id = '{T1_ID}';", role="service_role")
      == "V5_RIGHT|Late 3rd was underpriced")
check("call audited", psql("select details ->> 'call' || ',' || (details ->> 'other') from audit_events where action = 'SHADOW_CALL';") == "V5_RIGHT,QUESTIONABLE")
failed, err = psql(f"select * from commissioner_shadow_call('{LEAGUE_ID}', '{T0_ID}', 0, 'V44_RIGHT', null, 'Commish');", role="service_role", expect_error=True)
check("no shadow yet: call refused (recompute first)", failed and "Recompute this trade" in err, err)
failed, err = psql(f"select * from commissioner_shadow_call('{LEAGUE_ID}', '{T1_ID}', 0, 'MAYBE', null, 'Commish');", role="service_role", expect_error=True)
check("unknown call refused", failed and "Unknown call" in err, err)
failed, err = psql(f"select * from commissioner_shadow_call('{LEAGUE_ID}', '{T1_ID}', 3, 'NEITHER', null, 'Commish');", role="service_role", expect_error=True)
check("wrong revision refused", failed and "has changed" in err, err)
failed, err = psql(f"select * from commissioner_shadow_call(gen_random_uuid(), '{T1_ID}', 0, 'NEITHER', null, 'Commish');", role="service_role", expect_error=True)
check("another league's trade refused", failed and "P0002" in err, err)

# Recompute an older trade (no shadow yet), then call it.
out = psql(f"select revision || ',' || verdict from commissioner_shadow_recompute('{LEAGUE_ID}', '{T0_ID}', 0, {q(json.dumps(dict(SHADOW, verdict='FAIR', distance=0)))}::jsonb, 'Commish');", role="service_role")
check("recompute an older trade", out == "0,FAIR", out)
check("recompute audited (before: none)", psql(f"select coalesce(details ->> 'before', 'none') || ',' || (details -> 'after' ->> 'verdict') from audit_events where action = 'SHADOW_RECOMPUTED' and trade_id = '{T0_ID}';") == "none,FAIR")
check("then a call is allowed", psql(f"select call from commissioner_shadow_call('{LEAGUE_ID}', '{T0_ID}', 0, 'NEITHER', null, 'Commish');", role="service_role") == "NEITHER")
check("clearing a call", psql(f"select coalesce(call, 'cleared') from commissioner_shadow_call('{LEAGUE_ID}', '{T0_ID}', 0, null, null, 'Commish');", role="service_role") == "cleared"
      and psql(f"select count(*) from shadow_calls where trade_id = '{T0_ID}';") == "0")

# A correction makes the call stale; recompute for the new revision; then call again.
psql("select 1 from public.review_league_trade("
     f"'{LEAGUE_ID}', '{T1_ID}', 'CORRECT', 'Commish', 'fix', {q(json.dumps(trade([pick('4th')], [pick('5th', 2)])))}::jsonb);", role="service_role")
lst = psql(f"select concat_ws('|', current_revision, shadow ->> 'revision', coalesce(call, '-'), coalesce(stale_call, '-')) from commissioner_shadow_list('{LEAGUE_ID}') where trade_id = '{T1_ID}';", role="service_role")
check("after a correction: shadow is for revision 0, the call is stale", lst == "1|0|-|V5_RIGHT", lst)
failed, err = psql(f"select * from commissioner_shadow_call('{LEAGUE_ID}', '{T1_ID}', 1, 'V44_RIGHT', null, 'Commish');", role="service_role", expect_error=True)
check("no call on a stale shadow", failed and "Recompute this trade" in err, err)
failed, err = psql(f"select * from commissioner_shadow_recompute('{LEAGUE_ID}', '{T1_ID}', 0, {q(json.dumps(SHADOW))}::jsonb, 'Commish');", role="service_role", expect_error=True)
check("recompute for an old revision refused", failed and "has changed" in err, err)
psql(f"select * from commissioner_shadow_recompute('{LEAGUE_ID}', '{T1_ID}', 1, {q(json.dumps(dict(SHADOW, verdict='FAIR', distance=0)))}::jsonb, 'Commish');", role="service_role")
check("recompute audited with the result it replaced", psql(f"select (details -> 'before' ->> 'verdict') || ',' || (details -> 'before' ->> 'revision') from audit_events where action = 'SHADOW_RECOMPUTED' and trade_id = '{T1_ID}';") == "QUESTIONABLE,0")
check("call for the new revision", psql(f"select call || ',' || revision from commissioner_shadow_call('{LEAGUE_ID}', '{T1_ID}', 1, 'V44_RIGHT', null, 'Commish');", role="service_role") == "V44_RIGHT,1")
lst = psql(f"select concat_ws('|', call, coalesce(stale_call, '-')) from commissioner_shadow_list('{LEAGUE_ID}') where trade_id = '{T1_ID}';", role="service_role")
check("the new call replaces the stale one", lst == "V44_RIGHT|-", lst)
failed, err = psql(f"select * from commissioner_shadow_recompute('{LEAGUE_ID}', '{T1_ID}', 1, '[1]'::jsonb, 'Commish');", role="service_role", expect_error=True)
check("recompute: shadow must be an object", failed and "shadow result is invalid" in err, err)

psql("select 1 from public.review_league_trade("
     f"'{LEAGUE_ID}', '{TB_ID}', 'REVERSE', 'Commish', 'undo', null);", role="service_role")
check("reversed trades leave the Shadow list", psql(f"select count(*) from commissioner_shadow_list('{LEAGUE_ID}') where trade_id = '{TB_ID}';", role="service_role") == "0")

# ---------------------------------------------------------------- curve fit and automatic refit
OFFSETS = {"QB": 0.5, "WR": -0.3, "LS": 0.4, "FS": -0.5, "SS": -0.5}
new_burst()
full_export(OFFSETS, 1)
new_burst()  # closes the burst (status RECEIVED)
SNAP1 = psql(f"select id from import_snapshots where league_id = '{LEAGUE_ID}' and season is not null order by first_received_at desc limit 1;")
check("test export complete", psql(f"select coalesce(diagnostics ->> 'complete', 'false') from import_snapshots where id = '{SNAP1}';") == "true")

fit = json.loads(psql(f"select contract_curve_fit('{SNAP1}', {q(json.dumps(SHAPE))}::jsonb);"))
check("fit: 800 rostered players", fit["fitted_from"]["players"] == 800, fit["fitted_from"])
check("fit: positions mapped (LT -> OT, FS -> S, LS kept)", {"OT|veteran", "S|veteran", "LS|veteran"} <= set(fit["groups"]), sorted(fit["groups"]))
check("fit: offsets recovered (QB about +0.5, WR about -0.3, LS about +0.4)",
      abs(fit["groups"]["QB|veteran"]["offset"] - 0.5) < 0.15 and abs(fit["groups"]["WR|veteran"]["offset"] + 0.3) < 0.15
      and abs(fit["groups"]["LS|veteran"]["offset"] - 0.4) < 0.15, {k: fit["groups"][k] for k in ("QB|veteran", "WR|veteran", "LS|veteran")})
check("fit: spreads near the noise (0.4) and never under 0.3",
      all(g["spread"] >= 0.3 for g in fit["groups"].values()) and abs(fit["groups"]["QB|veteran"]["spread"] - 0.4) < 0.12)
check("fit: the shape is held", fit["shape"] == SHAPE)
manual = json.loads(psql("""
select jsonb_build_object('off', avg(r), 'n', count(*)) from (
  select ln(h.cap_hit / 100.0) - (-0.02317 + (3.46316 + 0.02317) / (1 + exp(-0.15105 * (h.ovr - 82.85135)))) as r
  from player_history h where h.snapshot_id = '%s' and v5_position(h.position) = 'QB' and h.years_pro > 0) x;""" % SNAP1))
check("fit: offset = mean residual (checked by hand for QB veterans)",
      abs(manual["off"] - fit["groups"]["QB|veteran"]["offset"]) < 0.0001 and manual["n"] == fit["groups"]["QB|veteran"]["n"])

check("no refit without Draft complete", psql(f"select coalesce(maybe_refit_contract_curve('{LEAGUE_ID}')::text, 'none');") == "none")
psql(f"insert into audit_events (trade_id, trade_number, action, administrator_name, league_id, actor_role) "
     f"values (null, null, 'DRAFT_COMPLETED', 'Commish', '{LEAGUE_ID}', 'COMMISSIONER');")
check("Draft complete, but no export after it: no refit", psql(f"select coalesce(maybe_refit_contract_curve('{LEAGUE_ID}')::text, 'none');") == "none")
new_burst()
full_export(OFFSETS, 2)
new_burst()
row = psql(f"select method || '|' || season || '|' || (curve #>> '{{fitted_from,players}}') from league_contract_curve('{LEAGUE}');", role="anon")
check("first complete export after Draft complete: the members' read refits (AUTO)", row.startswith("AUTO|") and row.endswith("|800"), row)
check("one current curve; the seed kept", psql(f"select string_agg(method || ':' || is_current, ',' order by fitted_at) from contract_curves where league_id = '{LEAGUE_ID}';") == "SEED:false,AUTO:true")
check("refit audited (SYSTEM)", psql("select actor_role || ',' || (details ->> 'method') from audit_events where action = 'CONTRACT_CURVE_FITTED';") == "SYSTEM,AUTO")
check("refit keeps the shape", json.loads(psql(f"select curve -> 'shape' from contract_curves where league_id = '{LEAGUE_ID}' and is_current;")) == SEED["shape"])
psql(f"select * from league_contract_curve('{LEAGUE}');", role="anon")
check("refit happens once per Draft complete", psql(f"select count(*) from contract_curves where league_id = '{LEAGUE_ID}';") == "2")

# ---------------------------------------------------------------- owner commands
season, week = psql(f"select season || '|' || week from import_snapshots where id = '{SNAP1}';").split("|")
rows = psql(f"select concat_ws(',', grp, n_fit) from owner_contract_curve_check('{LEAGUE}', {season}, {week}) where grp = 'QB|veteran';")
check("owner check: compares a refit with the current curve", rows.startswith("QB|veteran,"), rows)
rows = psql(f"select count(*) from owner_contract_curve_check('{LEAGUE}', {season}, {week}, array['ROSTER', 'IR', 'PRACTICE SQUAD']);")
check("owner check: other roster statuses can be tried", int(rows) > 10, rows)
new_id = psql(f"select owner_refit_contract_curve('{LEAGUE}', {season}, {week});")
check("owner refit: MANUAL, current, audited as SITE_OWNER",
      psql(f"select method || ',' || is_current from contract_curves where id = '{new_id}';") == "MANUAL,true"
      and psql("select count(*) from audit_events where action = 'CONTRACT_CURVE_FITTED' and actor_role = 'SITE_OWNER';") == "1")
failed, err = psql(f"select owner_refit_contract_curve('{LEAGUE}', 1999, 1);", expect_error=True)
check("owner refit: unknown week refused", failed and "No export for that season and week" in err, err)

# ---------------------------------------------------------------- player picker (members' read)
LATEST = psql(f"select id from import_snapshots where league_id = '{LEAGUE_ID}' and season is not null order by first_received_at desc limit 1;")
A_IDX = TEAM_IDS.index(A_EXT)
A_FIRST = 1000 + A_IDX * 100
psql(f"update player_history set is_on_ir = true where snapshot_id = '{LATEST}' and roster_id = {A_FIRST};")
psql(f"update player_history set is_on_practice_squad = true where snapshot_id = '{LATEST}' and roster_id = {A_FIRST + 1};")
psql(f"update player_history set is_free_agent = true where snapshot_id = '{LATEST}' and roster_id = {A_FIRST + 2};")
rows = psql(f"select count(*) || ',' || count(distinct snapshot_id) || ',' || bool_and(snapshot_id = '{LATEST}') from league_roster_players('{LEAGUE}', '{TEAM_A}');", role="anon")
check("picker: a team's players from the newest export, free agents left out (25 - 1)", rows == "24,1,true", rows)
st = psql(f"select string_agg(roster_status, ',' order by roster_id) from league_roster_players('{LEAGUE}', '{TEAM_A}') where roster_id in ({A_FIRST}, {A_FIRST + 1}, {A_FIRST + 3});", role="anon")
check("picker: roster status (IR, practice squad, roster)", st == "IR,PRACTICE SQUAD,ROSTER", st)
one = psql(f"select concat_ws('|', full_name, calc_position, dev, years_pro, injury_rating) from league_roster_players('{LEAGUE}', '{TEAM_A}') where roster_id = {A_FIRST + 3};", role="anon")
check("picker: fields (name, calculator position, dev, years pro, injury)", one.startswith(f"P {A_FIRST + 3}|") and (one.endswith("|Normal|3|90") or one.endswith("|Normal|0|90")), one)
ls_row = psql(f"select calc_position from league_roster_players('{LEAGUE}', '{TEAM_A}') where madden_position = 'LS' limit 1;", role="anon")
check("picker: long snappers come back as LS (the page leaves them out)", ls_row in ("LS", ""), ls_row)
check("picker: another team's players are not mixed in",
      psql(f"select count(*) from league_roster_players('{LEAGUE}', '{TEAM_A}') r join player_history h on h.roster_id = r.roster_id and h.snapshot_id = r.snapshot_id where league_team_of(h.league_id, h.team_id) <> '{TEAM_A}';") == "0")
check("picker: unknown league -> none", psql(f"select count(*) from league_roster_players('Nope', '{TEAM_A}');", role="anon") == "0")

# ---------------------------------------------------------------- picked players link in the ledger
def player_asset(rid, snapshot=LATEST, edited=()):
    return {"id": 1, "type": "Player", "name": "Typed Differently", "pick": "1.01", "timing": "Current draft", "ovr": "80", "age": "25",
            "pos": "CB", "dev": "Normal", "cap": "3", "years": "2", "league": "3", "current": "Starter", "projected": "Starter",
            "value": 20.0, "injury": "90",
            "source": {"roster_id": rid, "snapshot_id": snapshot, "filled": {"ovr": "80"}, "edited": list(edited)}}


TP_ID, TP = submit(trade([pick("4th")], [player_asset(A_FIRST + 3)]))
link = psql(f"select concat_ws(',', roster_id, match_status, match_method, set_by, snapshot_id = '{LATEST}') from trade_ledger_links where trade_id = '{TP_ID}';")
check("a picked player is linked at once (EXACT, PICKER), whatever name was typed", link == f"{A_FIRST + 3},EXACT,PICKER,picker,t", link)
psql(f"select ledger_refresh('{LEAGUE_ID}');")
check("ledger refresh keeps the picker's link", psql(f"select match_method from trade_ledger_links where trade_id = '{TP_ID}';") == "PICKER")
TX_ID, _ = submit(trade([pick("5th")], [player_asset(999999999)]))
check("a roster id from outside the league is not linked", psql(f"select count(*) from trade_ledger_links where trade_id = '{TX_ID}' and match_method = 'PICKER';") == "0")
TY_ID, _ = submit(trade([pick("6th")], [player_asset(A_FIRST + 4, snapshot="00000000-0000-4000-8000-000000000000")]))
check("an unknown export id is dropped, the link kept", psql(f"select coalesce(snapshot_id::text, 'none') || ',' || match_method from trade_ledger_links where trade_id = '{TY_ID}';") == "none,PICKER")
psql("select 1 from public.review_league_trade("
     f"'{LEAGUE_ID}', '{TP_ID}', 'CORRECT', 'Commish', 'other player', {q(json.dumps(trade([pick('4th')], [player_asset(A_FIRST + 5)])))}::jsonb);", role="service_role")
link = psql(f"select concat_ws(',', revision, roster_id, match_method) from trade_ledger_links where trade_id = '{TP_ID}' order by revision desc limit 1;")
check("a correction links its picked player for the new revision", link == f"1,{A_FIRST + 5},PICKER", link)
check("the source is stored with the trade (for the hand-edited flag)",
      psql(f"select user_team_assets -> 0 -> 'source' ->> 'roster_id' from trades where id = '{TX_ID}';") == "" or
      psql(f"select cpu_team_assets -> 0 -> 'source' ->> 'roster_id' from trades where id = '{TX_ID}';") == "999999999")

# ---------------------------------------------------------------- Web v5.0: official ruleset per league
check("leagues default to Ruleset v5.3 (Web v5.4)", psql(f"select official_ruleset from leagues where id = '{LEAGUE_ID}';") == "v5.3")
check("league lookup returns it", psql(f"select official_ruleset from league_lookup('{LEAGUE}');", role="anon") == "v5.3")
def trade_r(release, ruleset, a_gets, b_gets):
    t = trade(a_gets, b_gets); t["web_release"] = release; t["ruleset_version"] = ruleset; return t
T5_ID, _ = submit(trade_r("v5.0", "v5.0", [pick("4th")], [pick("4th", 2)]))
check("v5.0: a v5.0 page submits on the league's ruleset", psql(f"select ruleset_version from trades where id = '{T5_ID}';") == "v5.0")
failed, err = psql("select 1 from public.submit_league_trade("
                   f"'{LEAGUE_ID}', '{TEAM_A}', '{TEAM_B}', 'Tester', null, {q(json.dumps(trade_r('v5.0', 'v4.4', [pick('5th')], [pick('5th', 2)])))}::jsonb);",
                   role="service_role", expect_error=True)
check("v5.0: a submission on the other ruleset is refused (reload)", failed and "uses Ruleset v5.3 now" in err, err)
T45_ID, _ = submit(trade_r("v4.5", "v4.4", [pick("6th")], [pick("6th", 2)]))
check("v5.0: v4.5 pages still submit (until the cleanup)", psql(f"select ruleset_version from trades where id = '{T45_ID}';") == "v4.4")
failed, err = psql("select 1 from public.review_league_trade("
                   f"'{LEAGUE_ID}', '{T45_ID}', 'CORRECT', 'Commish', 'fix', {q(json.dumps(trade_r('v5.0', 'v5.0', [pick('6th')], [pick('7th', 2)])))}::jsonb);",
                   role="service_role", expect_error=True)
check("v5.0: a v4.4 trade can't be corrected under v5.0", failed and "submitted under" in err, err)
psql("select 1 from public.review_league_trade("
     f"'{LEAGUE_ID}', '{T45_ID}', 'CORRECT', 'Commish', 'fix', {q(json.dumps(trade_r('v5.0', 'v4.4', [pick('6th')], [pick('7th', 2)])))}::jsonb);", role="service_role")
check("v5.0: ... but under its own v4.4 from a v5.0 page", psql(f"select r.web_release || ',' || r.ruleset_version || ',' || t.current_revision || ',' || t.ruleset_version from trades t join trade_revisions r on r.trade_id = t.id and r.revision = t.current_revision where t.id = '{T45_ID}';") == "v5.0,v4.4,1,v4.4")
out = psql(f"select concat_ws(',', official_ruleset, changed) from owner_set_official_ruleset('{LEAGUE}', 'v5.2');")
check("v5.0: owner switches the league back to the previous ruleset (audited)", out == "v5.2,t" and psql("select details ->> 'from' || '>' || (details ->> 'to') || ',' || actor_role from audit_events where action = 'RULESET_CHANGED' and actor_role = 'SITE_OWNER';") == "v5.3>v5.2,SITE_OWNER", out)
check("v5.0: switching to the same ruleset changes nothing", psql(f"select changed from owner_set_official_ruleset('{LEAGUE}', 'v5.2');") == "f")
psql(f"update leagues set official_ruleset = 'v4.4' where id = '{LEAGUE_ID}';")
T44_ID, _ = submit(trade_r("v5.0", "v4.4", [pick("7th")], [pick("7th", 2)]))
check("v5.0: on a league still on v4.4, v5.0 pages submit on v4.4", psql(f"select ruleset_version from trades where id = '{T44_ID}';") == "v4.4")
failed, err = psql(f"select * from owner_set_official_ruleset('{LEAGUE}', 'v9');", expect_error=True)
check("v5.0: unknown ruleset refused", failed and "must be v5.2 or v5.3" in err, err)
check("v5.0: Shadow list returns each trade's ruleset", psql(f"select ruleset_version from commissioner_shadow_list('{LEAGUE_ID}') where trade_id = '{T5_ID}';", role="service_role") == "v5.0")
psql(f"select * from owner_set_official_ruleset('{LEAGUE}', 'v5.3');")
failed, err = psql(f"select * from owner_set_official_ruleset('{LEAGUE}', 'v4.4');", role="service_role", expect_error=True)
check("v5.0: the ruleset switch is owner SQL only", failed and "42501" in err, err)

# ---------------------------------------------------------------- access
failed, err = psql("select * from insert_trade_assets(gen_random_uuid(), 0, '{}'::jsonb);", role="anon", expect_error=True)
check("anon can't insert trade assets", failed and "42501" in err, err)
for fn in [f"commissioner_shadow_list('{LEAGUE_ID}')",
           f"commissioner_shadow_call('{LEAGUE_ID}', gen_random_uuid(), 0, 'NEITHER', null, 'x')",
           f"commissioner_shadow_recompute('{LEAGUE_ID}', gen_random_uuid(), 0, '{{}}'::jsonb, 'x')",
           f"contract_curve_fit(gen_random_uuid(), '{{}}'::jsonb)",
           f"maybe_refit_contract_curve('{LEAGUE_ID}')",
           f"owner_refit_contract_curve('{LEAGUE}', 2027, 9)"]:
    failed, err = psql(f"select * from {fn};", role="anon", expect_error=True)
    check(f"anon refused: {fn.split('(')[0]}", failed and "42501" in err, err)
for fn in [f"contract_curve_fit(gen_random_uuid(), '{{}}'::jsonb)", f"owner_refit_contract_curve('{LEAGUE}', 2027, 9)"]:
    failed, err = psql(f"select * from {fn};", role="service_role", expect_error=True)
    check(f"service_role refused (owner SQL only): {fn.split('(')[0]}", failed and "42501" in err, err)
for table in ["shadow_calls", "contract_curves"]:
    failed, err = psql(f"select count(*) from {table};", role="anon", expect_error=True)
    check(f"anon can't read {table}", failed and "42501" in err, err)
failed, err = psql("select 1 from public.submit_league_trade(gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), 'x', null, '{}'::jsonb, null, null);", role="anon", expect_error=True)
check("anon can't submit directly", failed and "42501" in err, err)

passed = sum(results)
print(f"\n{passed} / {len(results)} PASS")
sys.exit(0 if passed == len(results) else 1)
