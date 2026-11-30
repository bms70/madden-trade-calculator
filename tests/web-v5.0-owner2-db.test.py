#!/usr/bin/env python3
"""Web v5.0 Owner mode (part 2) and feedback: database tests.

Runs against a SCRATCH Postgres 15+ server, never the live Supabase project.
Checks owner_web_action (new league setup, running leagues, repairs, contract
curve with and without the shape refit, oversight, feedback inbox), typed
confirmation, the shape fit recovering a known curve, and feedback (off by
default, limits, owner only).

Usage (from the repo root):
    PGHOST=/tmp PGPORT=5544 PGUSER=postgres python3 tests/web-v5.0-owner2-db.test.py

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
DB = "web_v50_owner2_test"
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


SHAPE = {"L": -0.02317, "U": 3.46316, "k": 0.15105, "m": 82.85135}
POSITIONS = ["QB", "HB", "WR", "TE", "LT", "LG", "C", "RG", "RT", "LEDG", "REDG", "DT", "MIKE", "WILL", "SAM",
             "CB", "FS", "SS", "K", "P", "LS", "FB"]
OFFSETS = {"QB": 0.45, "WR": -0.3, "S": -0.45, "FS": -0.45, "SS": -0.45}


def roster(team, n, rng, base_id):
    out = []
    for i in range(n):
        pos = POSITIONS[(base_id + i) % len(POSITIONS)]
        ovr = rng.randint(60, 97)
        s = SHAPE["L"] + (SHAPE["U"] - SHAPE["L"]) / (1 + math.exp(-SHAPE["k"] * (ovr - SHAPE["m"])))
        cap = math.exp(s + OFFSETS.get(pos, 0) + rng.gauss(0, 0.15))
        out.append({"rosterId": base_id + i, "teamId": team, "firstName": "P", "lastName": f"{base_id + i}",
                    "position": pos, "playerBestOvr": ovr, "age": 25, "devTrait": 0,
                    "capHit": max(1, round(cap * 100)), "contractYearsLeft": 2, "yearsPro": 3,
                    "contractLength": 3, "contractSalary": 1000000, "contractBonus": 0, "injuryRating": 90,
                    "isOnPracticeSquad": False, "isOnIR": False, "isFreeAgent": False})
    return out


def act(action, league=None, args=None, token=None, expect_error=False):
    sql = (f"select owner_web_action('{token or T}', '{action}', "
           f"{('%s::uuid' % q(league)) if league else 'null'}, {q(json.dumps(args or {}))}::jsonb);")
    out = psql(sql, role="service_role", expect_error=expect_error)
    if expect_error:
        return out
    return json.loads(out) if out else None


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
MIG = "20261129050000_web_v5_owner_mode_2.sql"
check("owner mode part 2 migration present", MIG in migrations)
for m in migrations:
    with open(os.path.join(ROOT, "supabase", "migrations", m), encoding="utf-8") as f:
        psql(f.read())

psql("select * from owner_set_github_user('123456', 'owner-login');")
psql(f"select owner_session_start('{sha('tok')}', '123456', 'owner-login', 'x');", role="service_role")
T = sha("tok")

# ---------------------------------------------------------------- new league setup
created = act("CREATE_LEAGUE", args={"name": LEAGUE})
LEAGUE_ID = created["league_id"]
SECRET = created["import_secret"]
check("create league: returns the league and its import secret once", created["league_name"] == LEAGUE and len(SECRET) == 48 and LEAGUE_ID)
check("create league: only the secret's hash is stored", psql(f"select import_secret_sha256 = '{sha(SECRET)}' from leagues where id = '{LEAGUE_ID}';") == "t")
bad, err = act("CREATE_LEAGUE", args={"name": " test  LEAGUE "}, expect_error=True)
check("create league: a name already in use is refused (23505)", bad and "23505" in err)
check("create league: audited", psql(f"select actor_role from audit_events where action = 'LEAGUE_CREATED' and league_id = '{LEAGUE_ID}';") == "SITE_OWNER")
bad, err = act("SET_PASSWORD", LEAGUE_ID, {"password": "short"}, expect_error=True)
check("password: 8 characters or more", bad and "22023" in err)
check("password: set", act("SET_PASSWORD", LEAGUE_ID, {"password": "a-long-password"})[0]["result"] == "Password set."
      and psql(f"select commissioner_password_hash is not null from leagues where id = '{LEAGUE_ID}';") == "t")

with open(os.path.join(CAPTURE, "leagueteams.json"), encoding="utf-8") as f:
    LEAGUETEAMS = f.read()
with open(os.path.join(CAPTURE, "standings.json"), encoding="utf-8") as f:
    STANDINGS = f.read()
TEAM_IDS = [t["teamId"] for t in json.loads(LEAGUETEAMS)["leagueTeamInfoList"]]
record("leagueteams", LEAGUETEAMS)
teams = act("LOAD_TEAMS", LEAGUE_ID)
check("first export: teams load from it", len(teams) == len(TEAM_IDS) and psql(f"select count(*) from league_teams where league_id = '{LEAGUE_ID}';") == str(len(TEAM_IDS)))
picks = act("SETUP_PICKS", LEAGUE_ID, {"draft_year": 2028})
check("draft picks: set up from the starting year", picks and picks[0]["draft_year"] == 2028 and picks[0]["picks"] > 0, picks)

# ---------------------------------------------------------------- running leagues
check("rename", act("RENAME", LEAGUE_ID, {"new_name": "Renamed League"})[0]["new_name"] == "Renamed League")
act("RENAME", LEAGUE_ID, {"new_name": LEAGUE})
bad, err = act("SET_STATUS", LEAGUE_ID, {"status": "ARCHIVED", "confirm_name": "nope"}, expect_error=True)
check("archive: needs the typed league name", bad and "Type the league name" in err)
check("archive and reactivate", act("SET_STATUS", LEAGUE_ID, {"status": "ARCHIVED", "confirm_name": LEAGUE})[0]["status"] == "ARCHIVED"
      and act("SET_STATUS", LEAGUE_ID, {"status": "ACTIVE", "confirm_name": LEAGUE})[0]["status"] == "ACTIVE")
bad, err = act("ROTATE_SECRET", LEAGUE_ID, {}, expect_error=True)
check("rotate secret: needs the typed league name", bad and "Type the league name" in err)
new_secret = act("ROTATE_SECRET", LEAGUE_ID, {"confirm_name": LEAGUE})[0]["import_secret"]
check("rotate secret: a new secret; the old one stops working", new_secret != SECRET
      and psql(f"select import_secret_sha256 = '{sha(new_secret)}' from leagues where id = '{LEAGUE_ID}';") == "t")
SECRET = new_secret

# ---------------------------------------------------------------- an export, then the curve
rng = random.Random(7)
for idx, t in enumerate(TEAM_IDS):
    record(f"team/{t}/roster", json.dumps({"rosterInfoList": roster(t, 30, rng, 1000 + idx * 100), "success": True}))
record("standings", STANDINGS)
record("freeagents/roster", json.dumps({"rosterInfoList": [], "success": True}))
psql("update import_snapshots set last_received_at = now() - interval '11 minutes';")
SEASON, WEEK = psql(f"select season || ',' || week from import_snapshots where league_id = '{LEAGUE_ID}' and season is not null order by first_received_at desc limit 1;").split(",")

curves = act("CURVES", LEAGUE_ID)
check("curves: the seed is current, and the export is offered", len(curves["curves"]) >= 1 and curves["curves"][0]["is_current"]
      and curves["curves"][0]["curve"]["shape"]["k"] == SHAPE["k"] and any(e["season"] == int(SEASON) and e["week"] == int(WEEK) for e in curves["exports"]), curves)
check("curve check against the export", len(act("CURVE_CHECK", LEAGUE_ID, {"season": int(SEASON), "week": int(WEEK)})) > 0)

held = act("REFIT_CURVE", LEAGUE_ID, {"season": int(SEASON), "week": int(WEEK)})
check("refit, shape held: same shape, new offsets", held["shape"]["k"] == SHAPE["k"] and held["shape_fit"] is None and held["players"] >= 500, held)

# Knock the current shape off, then refit the shape too: it should come back.
psql(f"update contract_curves set curve = jsonb_set(curve, '{{shape}}', '{{\"L\": 0.3, \"U\": 3.0, \"k\": 0.1, \"m\": 79}}') where league_id = '{LEAGUE_ID}' and is_current;")
fitted = act("REFIT_CURVE", LEAGUE_ID, {"season": int(SEASON), "week": int(WEEK), "shape": True})
sh = fitted["shape"]
check("refit, shape too: recovers the S-curve the export was made from",
      abs(sh["k"] - SHAPE["k"]) < 0.01 and abs(sh["m"] - SHAPE["m"]) < 0.5 and abs((sh["U"] - sh["L"]) - (SHAPE["U"] - SHAPE["L"])) < 0.1, sh)
check("refit, shape too: offsets average zero, so L and U match the generator", abs(sh["L"] - SHAPE["L"]) < 0.15 and abs(sh["U"] - SHAPE["U"]) < 0.15, sh)
check("refit, shape too: fit details kept", fitted["shape_fit"]["players"] >= 500 and fitted["shape_fit"]["rms"] < 0.2, fitted["shape_fit"])
check("refit: one current curve, audited as the site owner, shape_fitted recorded",
      psql(f"select count(*) from contract_curves where league_id = '{LEAGUE_ID}' and is_current;") == "1"
      and psql("select string_agg(details ->> 'shape_fitted', ',' order by occurred_at) from audit_events where action = 'CONTRACT_CURVE_FITTED' and actor_role = 'SITE_OWNER';") == "false,true")
check("curves: history kept; only the current one carries its curve",
      [c["is_current"] for c in act("CURVES", LEAGUE_ID)["curves"]][:3] == [True, False, False]
      and all(c["curve"] is None for c in act("CURVES", LEAGUE_ID)["curves"][1:]))
bad, err = act("REFIT_CURVE", LEAGUE_ID, {"season": 1999, "week": 1}, expect_error=True)
check("refit: unknown export -> P0002", bad and "P0002" in err)

# ---------------------------------------------------------------- repairs
bad, err = act("REPLAY_PICKS", LEAGUE_ID, {}, expect_error=True)
check("repairs: need the typed league name", bad and "Type the league name" in err)
check("repairs: replay pick trades", isinstance(act("REPLAY_PICKS", LEAGUE_ID, {"confirm_name": LEAGUE}), list))
built = act("BUILD_IMPORT_HISTORY", LEAGUE_ID, {"confirm_name": LEAGUE})
check("repairs: rebuild import history", built and "payloads_built" in built[0], built)
check("repairs: move pre-league history", isinstance(act("MOVE_PRE_LEAGUE", LEAGUE_ID, {"confirm_name": LEAGUE}), list))
check("import history listing", isinstance(act("IMPORT_HISTORY", LEAGUE_ID), list))

# ---------------------------------------------------------------- oversight
other = act("CREATE_LEAGUE", args={"name": "Other League"})["league_id"]
all_rows = act("AUDIT")
check("audit: every league, newest first", {r["league_name"] for r in all_rows} >= {LEAGUE, "Other League"}
      and all_rows == sorted(all_rows, key=lambda r: r["occurred_at"], reverse=True))
check("audit: filter by league", {r["league_name"] for r in act("AUDIT", other)} == {"Other League"})
check("audit: filter by action", {r["action"] for r in act("AUDIT", args={"action": "league_created"})} == {"LEAGUE_CREATED"})
check("audit: limit", len(act("AUDIT", args={"limit": 2})) == 2)

# ---------------------------------------------------------------- feedback
check("feedback: off by default", psql("select feedback_enabled from site_flags();", role="anon") == "f")
check("feedback: refused while off", psql("select status from submit_feedback('BUG', 'hi', null, null, 'v5.0', null, 'browser-0000000000001');", role="anon") == "OFF"
      and psql("select count(*) from feedback;") == "0")
check("feedback: the owner turns it on", act("FEEDBACK_ENABLE", args={"enabled": True})["feedback_enabled"] is True
      and psql("select feedback_enabled from site_flags();", role="anon") == "t")
check("feedback: sent, with league and trade", psql(f"select status from submit_feedback('idea', ' More charts ', 'Pat', '{LEAGUE}', 'v5.0', '{{\"A\": []}}', 'browser-0000000000001');", role="anon") == "OK")
row = psql("select kind || ',' || message || ',' || name || ',' || (league_id is not null) || ',' || (client_sha256 <> 'browser-0000000000001') from feedback;")
check("feedback: stored trimmed; the browser ID only as a hash", row == "IDEA,More charts,Pat,true,true", row)
bad, err = psql("select * from submit_feedback('RANT', 'x', null, null, null, null, 'browser-0000000000001');", role="anon", expect_error=True)
check("feedback: type must be Bug, Idea or Other", bad and "22023" in err)
bad, err = psql(f"select * from submit_feedback('BUG', {q('x' * 1001)}, null, null, null, null, 'browser-0000000000001');", role="anon", expect_error=True)
check("feedback: message up to 1,000 characters", bad and "22023" in err)
for i in range(4):
    psql(f"select status from submit_feedback('BUG', 'm{i}', null, null, null, null, 'browser-0000000000001');", role="anon")
check("feedback: 5 a day from one browser", psql("select status from submit_feedback('BUG', 'six', null, null, null, null, 'browser-0000000000001');", role="anon") == "LIMIT"
      and psql("select status from submit_feedback('BUG', 'other browser', null, null, null, null, 'browser-0000000000002');", role="anon") == "OK")
denied, _ = psql("select * from feedback;", role="anon", expect_error=True)
check("feedback: members can't read it", denied)
inbox = act("FEEDBACK_LIST")
check("feedback inbox: newest first, all New", len(inbox) == 6 and all(f["status"] == "NEW" for f in inbox))
check("feedback inbox: filters", len(act("FEEDBACK_LIST", args={"kind": "idea"})) == 1 and len(act("FEEDBACK_LIST", LEAGUE_ID)) == 1)
fid = act("FEEDBACK_LIST", args={"kind": "IDEA"})[0]["id"]
act("FEEDBACK_SET", args={"feedback_id": fid, "status": "done", "note": " Added to the list "})
done = act("FEEDBACK_LIST", args={"status": "DONE"})
check("feedback inbox: mark Done with a note", len(done) == 1 and done[0]["owner_note"] == "Added to the list")
check("settings: feedback on, 5 new", act("SETTINGS") == {"feedback_enabled": True, "feedback_new": 5}, act("SETTINGS"))
act("FEEDBACK_ENABLE", args={"enabled": False})

# ---------------------------------------------------------------- access
bad, err = act("AUDIT", token=sha("nope"), expect_error=True)
check("every action needs a valid owner session (28000)", bad and "28000" in err)
bad, err = act("NOPE", LEAGUE_ID, expect_error=True)
check("unknown action refused", bad and "Unknown owner action" in err)
bad, err = act("RENAME", "00000000-0000-4000-8000-000000000000", {"new_name": "x"}, expect_error=True)
check("unknown league -> P0002", bad and "P0002" in err)
for role in ("anon", "authenticated"):
    denied, err = psql(f"select owner_web_action('{T}', 'AUDIT', null, '{{}}');", role=role, expect_error=True)
    check(f"access: {role} cannot call owner_web_action", denied and "permission denied" in err)
for fn in ("fit_contract_curve_shape(null, '{}')", "refit_contract_curve(null, null, 'MANUAL', 'x', null)"):
    denied, err = psql(f"select {fn};", role="service_role", expect_error=True)
    check(f"access: {fn.split('(')[0]} is internal", denied and "permission denied" in err)
for table in ("feedback", "site_settings"):
    denied, _ = psql(f"select * from {table};", role="authenticated", expect_error=True)
    check(f"access: authenticated cannot read {table}", denied)

passed = sum(results)
print(f"\n{passed} / {len(results)} {'PASS' if passed == len(results) else 'FAIL'}")
sys.exit(0 if passed == len(results) else 1)
