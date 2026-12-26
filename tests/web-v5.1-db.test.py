#!/usr/bin/env python3
"""Web v5.1: database tests.

Runs against a SCRATCH Postgres 15+ server, never the live Supabase project.
Checks the rookie fields in import history, the automatic draft rollover
(signal, once per draft, audited as SYSTEM, curve refit from the export), the
stale-export status and its Owner setting, the Owner league list (tally and
export status), pick origins in Trade History, league feedback (audience,
commissioner list and marks), and the v5.1 official-ruleset check.

Usage (from the repo root):
    PGHOST=/tmp PGPORT=5544 PGUSER=postgres python3 tests/web-v5.1-db.test.py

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
DB = "web_v51_test"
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


def roster(team, n, rng, base_id, rookies, rookie_year):
    out = []
    for i in range(n):
        pos = POSITIONS[(base_id + i) % len(POSITIONS)]
        rookie = i < rookies
        out.append({"rosterId": base_id + i, "teamId": team, "firstName": "P", "lastName": f"{base_id + i}",
                    "position": pos, "playerBestOvr": rng.randint(60, 95), "age": 22 if rookie else 26, "devTrait": 0,
                    "capHit": rng.randint(80, 3000), "contractYearsLeft": 2, "yearsPro": 0 if rookie else 4,
                    "contractLength": 3, "contractSalary": 1000000, "contractBonus": 0, "injuryRating": 90,
                    "rookieYear": rookie_year if rookie else rookie_year - 4,
                    "draftRound": (i % 7) + 1 if rookie else 3,
                    "isOnPracticeSquad": False, "isOnIR": False, "isFreeAgent": False})
    return out


def export(season, rookies_per_team, seed):
    """A complete export: every roster, standings for the season, teams, free agents."""
    rng = random.Random(seed)
    for idx, t in enumerate(TEAM_IDS):
        record(f"team/{t}/roster", json.dumps({"rosterInfoList": roster(t, 25, rng, 1000 + idx * 100, rookies_per_team, season), "success": True}))
    st = json.loads(STANDINGS)
    for s in st["teamStandingInfoList"]:
        s["calendarYear"] = season
    record("standings", json.dumps(st))
    record("leagueteams", LEAGUETEAMS)
    record("freeagents/roster", json.dumps({"rosterInfoList": [], "success": True}))
    close_burst()


def act(action, league=None, args=None, expect_error=False):
    sql = (f"select owner_web_action('{T}', '{action}', "
           f"{('%s::uuid' % q(league)) if league else 'null'}, {q(json.dumps(args or {}))}::jsonb);")
    out = psql(sql, role="service_role", expect_error=expect_error)
    if expect_error:
        return out
    return json.loads(out) if out else None


def owner_leagues():
    rows = psql(f"select to_jsonb(r) from owner_web_leagues('{T}') r;", role="service_role")
    return [json.loads(x) for x in rows.splitlines() if x]


def draft_year():
    return int(psql(f"select current_draft_year from leagues where id = '{LEAGUE_ID}';"))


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
MIG = "20261130010000_web_v5_1.sql"
check("v5.1 migration present", MIG in migrations)
for m in migrations:
    with open(os.path.join(ROOT, "supabase", "migrations", m), encoding="utf-8") as f:
        psql(f.read())

psql("select * from owner_set_github_user('123456', 'owner-login');")
psql(f"select owner_session_start('{sha('tok')}', '123456', 'owner-login', 'x');", role="service_role")
T = sha("tok")

created = act("CREATE_LEAGUE", args={"name": LEAGUE})
LEAGUE_ID = created["league_id"]
SECRET = created["import_secret"]
with open(os.path.join(CAPTURE, "leagueteams.json"), encoding="utf-8") as f:
    LEAGUETEAMS = f.read()
with open(os.path.join(CAPTURE, "standings.json"), encoding="utf-8") as f:
    STANDINGS = f.read()
TEAM_IDS = [t["teamId"] for t in json.loads(LEAGUETEAMS)["leagueTeamInfoList"]]
record("leagueteams", LEAGUETEAMS)
act("LOAD_TEAMS", LEAGUE_ID)
act("SETUP_PICKS", LEAGUE_ID, {"draft_year": 2028})
# Off by default since 20261226190000 (tests/manual-draft-rollover-db.test.py);
# turned on here to test the automatic rollover itself.
psql(f"update leagues set auto_draft_rollover = true where id = '{LEAGUE_ID}';")
TEAM_A, TEAM_B = psql(f"select string_agg(id::text, ',' order by external_team_id) from (select id, external_team_id from league_teams where league_id = '{LEAGUE_ID}' order by external_team_id limit 2) x;").split(",")
psql(f"update league_teams set controlled_by = 'USER' where id = '{TEAM_A}'; update league_teams set controlled_by = 'CPU' where id = '{TEAM_B}';")

# ---------------------------------------------------------------- export status before any roster export
st = json.loads(psql(f"select league_export_status('{LEAGUE_ID}');"))
check("export status: connected, 72-hour default", st["connected"] is True and st["stale_hours"] == 72, st)
check("export status: no complete export yet -> stale", st["stale"] is True and st["newest_complete_at"] is None, st)

# ---------------------------------------------------------------- an in-season export (2027): no rollover
export(2027, 4, 1)
check("import history: rookie year and draft round stored",
      psql(f"select count(*) from player_history h join import_snapshots s on s.id = h.snapshot_id where s.league_id = '{LEAGUE_ID}' and h.rookie_year = 2027 and h.draft_round between 1 and 7;") == str(4 * len(TEAM_IDS)))
st = json.loads(psql(f"select league_export_status('{LEAGUE_ID}');"))
check("export status: a fresh complete export -> not stale", st["stale"] is False and st["newest_complete"] is True and st["incomplete"] is False and st["hours_since"] == 0, st)
check("rollover: not due during the 2027 season", psql(f"select draft_rollover_due('{LEAGUE_ID}');", role="service_role") == "f")
psql(f"select count(*) from league_contract_curve('{LEAGUE}');", role="anon")
check("rollover: nothing happens on the members' read", draft_year() == 2028)

# ---------------------------------------------------------------- new league year, before the draft
export(2028, 2, 2)   # 64 players with rookie year 2028: under the 100 threshold
check("rollover: new league year but no draft class yet -> not due (the old hint said yes)",
      psql(f"select draft_rollover_due('{LEAGUE_ID}');", role="service_role") == "f")
psql(f"select count(*) from league_contract_curve('{LEAGUE}');", role="anon")
check("rollover: still the 2028 draft", draft_year() == 2028)

# An incomplete export (one roster only) must not count either.
rng = random.Random(3)
record(f"team/{TEAM_IDS[0]}/roster", json.dumps({"rosterInfoList": roster(TEAM_IDS[0], 25, rng, 9000, 25, 2028), "success": True}))
close_burst()
st = json.loads(psql(f"select league_export_status('{LEAGUE_ID}');"))
check("export status: the newest export finished incomplete -> flagged", st["incomplete"] is True and st["newest_complete"] is False, st)

# ---------------------------------------------------------------- after the draft
curves_before = int(psql(f"select count(*) from contract_curves where league_id = '{LEAGUE_ID}';"))
export(2028, 4, 4)   # 128 rookies
SNAP = psql(f"select id from import_snapshots where league_id = '{LEAGUE_ID}' order by first_received_at desc limit 1;")
check("rollover: due once the draft class is on rosters", psql(f"select draft_rollover_due('{LEAGUE_ID}');", role="service_role") == "t")
psql(f"select count(*) from league_contract_curve('{LEAGUE}');", role="anon")
check("rollover: the members' read rolls the draft over (2028 -> 2029)", draft_year() == 2029)
ev = psql(f"select actor_role || '|' || administrator_name || '|' || (details ->> 'automatic') || '|' || (details ->> 'snapshot_id') || '|' || (details ->> 'rookies') from audit_events where league_id = '{LEAGUE_ID}' and action = 'DRAFT_COMPLETED';")
check("rollover: audited once as SYSTEM, with the export and the rookie count", ev == f"SYSTEM|Automatic (export)|true|{SNAP}|128", ev)
check("rollover: 2028 picks used, 2031 picks created",
      psql(f"select count(*) filter (where draft_year = 2028 and status = 'USED') || ',' || count(*) filter (where draft_year = 2031 and status = 'ACTIVE') from draft_picks where league_id = '{LEAGUE_ID}';")
      == f"{7 * len(TEAM_IDS)},{7 * len(TEAM_IDS)}")
cur = psql(f"select method || '|' || (source_snapshot_id = '{SNAP}') from contract_curves where league_id = '{LEAGUE_ID}' and is_current;")
check("rollover: the contract curve refits from that export, once", cur == "AUTO|true" and int(psql(f"select count(*) from contract_curves where league_id = '{LEAGUE_ID}';")) == curves_before + 1, cur)
psql(f"select count(*) from league_contract_curve('{LEAGUE}');", role="anon")
psql(f"select commissioner_league_status('{LEAGUE_ID}');", role="service_role")
owner_leagues()
check("rollover: never twice for one draft (members' read, Commissioner, Owner list)",
      draft_year() == 2029 and psql(f"select count(*) from audit_events where league_id = '{LEAGUE_ID}' and action = 'DRAFT_COMPLETED';") == "1"
      and int(psql(f"select count(*) from contract_curves where league_id = '{LEAGUE_ID}';")) == curves_before + 1)
status = json.loads(psql(f"select commissioner_league_status('{LEAGUE_ID}');", role="service_role"))
lr = status["last_rollover"]
check("Commissioner status: the automatic rollover notice", lr["draft_year"] == 2028 and lr["new_current_draft_year"] == 2029 and lr["automatic"] is True and lr["export_received_at"], lr)
check("Commissioner status: export status included", status["export"]["newest_complete"] is True and status["export"]["stale"] is False, status["export"])

# A manual Draft complete still works and isn't marked automatic.
psql(f"select * from commissioner_draft_complete('{LEAGUE_ID}', 2029, 'Commish');", role="service_role")
lr = json.loads(psql(f"select commissioner_league_status('{LEAGUE_ID}');", role="service_role"))["last_rollover"]
check("manual Draft complete: still works, notice says who", draft_year() == 2030 and lr["automatic"] is False and lr["by"] == "Commish", lr)
denied, _ = psql(f"select maybe_draft_rollover('{LEAGUE_ID}');", role="anon", expect_error=True)
denied2, _ = psql(f"select commissioner_league_status('{LEAGUE_ID}');", role="anon", expect_error=True)
check("rollover and Commissioner status: not callable by members", denied and denied2)

# ---------------------------------------------------------------- stale exports
psql(f"update import_snapshots set first_received_at = first_received_at - interval '80 hours', last_received_at = last_received_at - interval '80 hours' where league_id = '{LEAGUE_ID}';")
st = json.loads(psql(f"select league_export_status('{LEAGUE_ID}');"))
check("stale: newest complete export 80 hours old -> stale at 72", st["stale"] is True and st["hours_since"] >= 80, st)
bad, err = act("SET_STALE_HOURS", LEAGUE_ID, {"hours": 5}, expect_error=True)
bad2, err2 = act("SET_STALE_HOURS", LEAGUE_ID, {"hours": "96"}, expect_error=True)
check("stale setting: 12 to 720 hours, a number", bad and "22023" in err and bad2 and "22023" in err2)
res = act("SET_STALE_HOURS", LEAGUE_ID, {"hours": 96})
check("stale setting: 96 hours -> no longer stale", res["export_stale_hours"] == 96 and res["export"]["stale"] is False, res)
check("stale setting: audited as the site owner",
      psql(f"select actor_role || '|' || (details ->> 'from') || '|' || (details ->> 'to') from audit_events where league_id = '{LEAGUE_ID}' and action = 'LEAGUE_SETTING_CHANGED';") == "SITE_OWNER|72|96")
check("Owner actions from Web v5.0 still work through the new function", act("SETTINGS")["feedback_enabled"] is False
      and act("RENAME", LEAGUE_ID, {"new_name": LEAGUE})[0]["new_name"] == LEAGUE)

# ---------------------------------------------------------------- trades: v5.1 ruleset check, pick origins, tally
def trade(a_gets, b_gets, verdict="FAIR", release="v5.1", ruleset="v5.0"):
    return {
        "web_release": release, "ruleset_version": ruleset,
        "user_team_assets": a_gets, "cpu_team_assets": b_gets,
        "user_raw_value": 10.0, "cpu_raw_value": 10.0,
        "user_adjusted_value": 10.0, "cpu_adjusted_value": 10.0, "adjusted_gap": 0,
        "verdict": verdict, "evaluation_mode": "DRAFT_ONLY", "protection_tier": None,
        "required_target": None, "fair_maximum": None,
        "trade_intelligence": [], "suggested_correction": None,
    }


def pick_asset(pick_id, label, id_):
    return {"id": id_, "type": "Draft Pick", "name": "", "pick": label, "timing": "Next year", "ovr": "", "age": "",
            "pos": "", "dev": "Normal", "cap": "", "years": "", "league": "", "current": "", "projected": "", "value": 7.0,
            "pick_id": pick_id}


def posture(ca, cb):
    return {"version": 1, "as_of": {"season": 2030, "stage_index": 1, "week": 9},
            "teams": [{"side": "A", "team": "AAA", "control": ca, "label": "BUBBLE", "strength": 0},
                      {"side": "B", "team": "BBB", "control": cb, "label": "BUBBLE", "strength": 0}], "warnings": []}


def submit(tr, shadow=None, post=None, expect_error=False):
    sql = ("select trade_id || '|' || trade_number from public.submit_league_trade("
           f"'{LEAGUE_ID}', '{TEAM_A}', '{TEAM_B}', 'Tester', null, {q(json.dumps(tr))}::jsonb, "
           f"{q(json.dumps(post)) + '::jsonb' if post else 'null'}, {q(json.dumps(shadow)) + '::jsonb' if shadow else 'null'});")
    out = psql(sql, role="service_role", expect_error=expect_error)
    if expect_error:
        return out
    return out.split("|")[0]


def shadow(verdict):
    return {"engine": "v4.4", "ruleset": "v4.4", "curve_id": None, "A": {"raw": 8.0, "adj": 8.0}, "B": {"raw": 8.0, "adj": 8.0},
            "verdict": verdict, "distance": 0.03, "mode": "DRAFT_ONLY", "favored": "A", "drivers": ["picks"]}


bad, err = submit(trade([], [], release="v5.1", ruleset="v4.4"), expect_error=True)
check("v5.1 submission must use the league's official ruleset (now v5.1; v5.0 pages accepted until the cleanup)", bad and "uses Ruleset v5.1" in err, err[-300:])

# B gives its own 2031 2nd; A gives B's... A gives a pick it got from another team.
B_OWN = psql(f"select id from draft_picks where league_id = '{LEAGUE_ID}' and owner_team_id = '{TEAM_B}' and original_team_id = '{TEAM_B}' and draft_year = 2031 and round = 2;")
OTHER = psql(f"select id from league_teams where league_id = '{LEAGUE_ID}' and id not in ('{TEAM_A}', '{TEAM_B}') order by external_team_id limit 1;")
OTHER_ABBR = psql(f"select abbreviation from league_teams where id = '{OTHER}';")
VIA = psql(f"select id from draft_picks where league_id = '{LEAGUE_ID}' and original_team_id = '{OTHER}' and draft_year = 2031 and round = 4;")
psql(f"update draft_picks set owner_team_id = '{TEAM_A}' where id = '{VIA}';")
T1 = submit(trade([pick_asset(B_OWN, "Mid 2nd", 1)], [pick_asset(VIA, "4th", 2)]),
            shadow("QUESTIONABLE"), posture("USER", "CPU"))
hist = psql(f"select pick_origins from league_trade_history('{LEAGUE}') where trade_id = '{T1}';", role="anon")
po = json.loads(hist)
B_ABBR = psql(f"select abbreviation from league_teams where id = '{TEAM_B}';")
check("pick origins: the other team's own pick", po.get(B_OWN) == {"year": 2031, "round": 2, "original": B_ABBR, "own": True}, po)
check("pick origins: a pick the submitting team got from another team", po.get(VIA) == {"year": 2031, "round": 4, "original": OTHER_ABBR, "own": False}, po)
check("pick origins: one entry per traded pick", len(po) == 2, po)
T0 = submit(trade([], []))
LFL = submit(dict(trade([], []), evaluation_mode="LIKE_FOR_LIKE_SWAP"))
check("a Ruleset v5.0 like-for-like swap can be stored", psql(f"select evaluation_mode from trades where id = '{LFL}';") == "LIKE_FOR_LIKE_SWAP")
bad, err = submit(dict(trade([], []), evaluation_mode="SIDEWAYS"), expect_error=True)
check("an unknown evaluation path is still refused", bad and "trades_evaluation_mode_allowed" in err)
check("pick origins: a trade with no picks -> empty", psql(f"select pick_origins from league_trade_history('{LEAGUE}') where trade_id = '{T0}';", role="anon") == "{}")

# Tally: T1 differs (QUESTIONABLE vs FAIR) between a human and a CPU team.
T2 = submit(trade([], []), shadow("UNFAIR"), posture("USER", "CPU"))
T3 = submit(trade([], []), shadow("FAIR"), posture("USER", "CPU"))          # same verdict: not counted as a disagreement
T4 = submit(trade([], []), shadow("UNFAIR"), posture("USER", "USER"))       # two humans: not counted
psql(f"select * from commissioner_shadow_call('{LEAGUE_ID}', '{T1}', 0, 'V5_RIGHT', null, 'Commish');", role="service_role")
mine = [l for l in owner_leagues() if l["league_id"] == LEAGUE_ID][0]
tally = mine["shadow_tally"]
check("Owner tally: compared, differ, calls and waiting", tally == {"compared": 3, "differ": 2, "v5_right": 1, "v44_right": 0, "neither": 0, "waiting": 1}, tally)
check("Owner list: export status and draft year", mine["export_status"]["stale_hours"] == 96 and mine["current_draft_year"] == 2030, mine)
cmd = psql(f"select count(*) from commissioner_shadow_list('{LEAGUE_ID}');", role="service_role")
check("Commissioner Shadow list unchanged", cmd == "6", cmd)

# ---------------------------------------------------------------- league feedback
act("FEEDBACK_ENABLE", args={"enabled": True})


def fb(audience, league, msg, client="browser-0000000000001", expect_error=False):
    return psql(f"select status from submit_feedback('idea', {q(msg)}, 'Pat', {q(league) if league else 'null'}, 'v5.1', null, '{client}'{(', ' + q(audience)) if audience else ''});",
                role="anon", expect_error=expect_error)


check("feedback: site feedback (the default audience)", fb(None, LEAGUE, "site one") == "OK")
check("feedback: league feedback", fb("league", LEAGUE, "league one") == "OK")
bad, err = fb("LEAGUE", None, "no league", expect_error=True)
check("feedback: league feedback needs a league", bad and "needs a league" in err)
bad, err = fb("TEAM", LEAGUE, "who", expect_error=True)
check("feedback: audience must be site or league", bad and "22023" in err)
rows = psql(f"select message || '|' || status from commissioner_feedback('{LEAGUE_ID}');", role="service_role")
check("Commissioner feedback: only the league's league feedback, New", rows == "league one|NEW", rows)
FID = psql("select id from feedback where audience = 'LEAGUE';")
out = psql(f"select status from commissioner_feedback_mark('{LEAGUE_ID}', '{FID}', 'done', ' Fixed the picks ', 'Commish');", role="service_role")
check("Commissioner feedback: mark Done with a note", out == "DONE"
      and psql(f"select league_status || '|' || league_note || '|' || league_marked_by || '|' || status from feedback where id = '{FID}';") == "DONE|Fixed the picks|Commish|NEW")
check("Commissioner feedback: audited", psql(f"select actor_role || '|' || (details ->> 'status') from audit_events where action = 'FEEDBACK_MARKED';") == "COMMISSIONER|DONE")
SITE_ID = psql("select id from feedback where audience = 'SITE';")
bad, err = psql(f"select * from commissioner_feedback_mark('{LEAGUE_ID}', '{SITE_ID}', 'SEEN', null, 'Commish');", role="service_role", expect_error=True)
bad2, err2 = psql(f"select * from commissioner_feedback_mark(gen_random_uuid(), '{FID}', 'SEEN', null, 'Commish');", role="service_role", expect_error=True)
check("Commissioner feedback: can't mark site feedback or another league's", bad and "P0002" in err and bad2 and "P0002" in err2)
bad, err = psql(f"select * from commissioner_feedback_mark('{LEAGUE_ID}', '{FID}', 'MAYBE', null, 'Commish');", role="service_role", expect_error=True)
check("Commissioner feedback: status must be New, Seen or Done", bad and "22023" in err)
inbox = act("FEEDBACK_LIST")
check("Owner inbox: everything, with audience and the commissioner's status",
      len(inbox) == 2 and {f["audience"] for f in inbox} == {"SITE", "LEAGUE"}
      and [f for f in inbox if f["audience"] == "LEAGUE"][0]["league_status"] == "DONE")
check("Owner inbox: filter by audience", [f["message"] for f in act("FEEDBACK_LIST", args={"audience": "site"})] == ["site one"])
denied, _ = psql(f"select * from commissioner_feedback('{LEAGUE_ID}');", role="anon", expect_error=True)
check("Commissioner feedback: not readable by members", denied)

# ---------------------------------------------------------------- grants
for fn in ["draft_rollover_signal(uuid)", "league_export_status(uuid)", "league_shadow_tally(uuid)",
           "league_last_rollover(uuid)", "web_v50_owner_action(text, text, uuid, jsonb)"]:
    check(f"internal only: {fn}",
          psql(f"select has_function_privilege('anon', 'public.{fn}', 'execute') or has_function_privilege('service_role', 'public.{fn}', 'execute');") == "f")
check("members can read the curve and history, and send feedback",
      psql("select has_function_privilege('anon', 'public.league_contract_curve(text)', 'execute') and has_function_privilege('anon', 'public.league_trade_history(text)', 'execute') and has_function_privilege('anon', 'public.submit_feedback(text, text, text, text, text, jsonb, text, text)', 'execute');") == "t")

passed = sum(results)
print(f"{passed} / {len(results)} {'PASS' if passed == len(results) else 'FAIL'}")
psql(f"drop database if exists {DB};", db="postgres")
sys.exit(0 if passed == len(results) else 1)
