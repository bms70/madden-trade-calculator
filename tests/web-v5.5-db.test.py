#!/usr/bin/env python3
"""Web v5.5 league rules and full team names: database tests.

Runs against a SCRATCH Postgres 15+ server, never the live Supabase project.
Builds a site on Web v5.4, applies the two v5.5 migrations, and checks that
nothing changes with the rules off, the verdict and captain rules, votes,
blocked trades logged by the commissioner, corrections, settings, captains,
access and the team names.

Usage (from the repo root):
    PGHOST=/tmp PGPORT=5544 PGUSER=postgres python3 tests/web-v5.5-db.test.py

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
DB = "web_v55_test"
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


MIG = "20261230010000_web_v5_5_league_rules.sql"
NAMES = "20261230020000_full_team_names.sql"


def apply(name):
    with open(os.path.join(ROOT, "supabase", "migrations", name), encoding="utf-8") as f:
        psql(f.read())


def player(name="", pos="WR", ovr="80", roster=None, edited=()):
    a = {"id": 1, "type": "Player", "name": name, "pos": pos, "ovr": ovr, "age": "25", "dev": "Star", "value": 30, "pick": "1.01"}
    if roster:
        a["source"] = {"roster_id": roster, "filled": {}, "edited": list(edited)}
    return a


PICK = {"id": 2, "type": "Draft Pick", "name": "", "pick": "4th", "timing": "Current draft", "value": 8}


def trade(verdict="FAIR", favors=None, gets=None, gives=None, release="v5.5"):
    """gets = what the submitting team receives (user_team_assets)."""
    read = "100 / 100. Inside the FAIR window." if verdict == "FAIR" else f"80 / 100. Favors {favors}; 3.0% outside the FAIR window."
    return {"web_release": release, "ruleset_version": "v5.3", "user_team_assets": gets or [PICK], "cpu_team_assets": gives or [dict(PICK, id=3)],
            "user_raw_value": 8, "cpu_raw_value": 8, "user_adjusted_value": 8, "cpu_adjusted_value": 8, "adjusted_gap": 0,
            "verdict": verdict, "evaluation_mode": "DRAFT_ONLY", "protection_tier": None, "required_target": None, "fair_maximum": None,
            "trade_intelligence": [{"label": "FAIRNESS SCORE", "value": read}], "suggested_correction": "x"}


def submit(a, b, t, reason=None, by=None, expect_error=False):
    extra = "" if reason is None else f", p_override_reason => {q(reason)}, p_override_by => {q(by)}"
    return psql(f"select trade_id from submit_league_trade('{L}', '{a}', '{b}', 'Tester', null, {q(json.dumps(t))}::jsonb{extra});",
                role="service_role", expect_error=expect_error)


def rule(tid):
    return psql(f"select coalesce(rule_status, '-') || ',' || coalesce(rule_code, '-') || ',' || review_status from trades where id = '{tid}';")


def review(tid, action, t=None, expect_error=False):
    body = "null" if t is None else q(json.dumps(t)) + "::jsonb"
    return psql(f"select * from review_league_trade('{L}', '{tid}', '{action}', 'Commish', 'because', {body});", role="service_role", expect_error=expect_error)


def refused(a, b, t, words):
    bad, err = submit(a, b, t, expect_error=True)
    return bad and words in err and "22023" in err


# ---------------------------------------------------------------- a site on Web v5.4
psql(f"drop database if exists {DB};", db="postgres")
psql(f"create database {DB};", db="postgres")
psql("""
do $$ begin
  if not exists (select from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
end $$;""")
migrations = sorted(os.listdir(os.path.join(ROOT, "supabase", "migrations")))
check("v5.5 migrations present", MIG in migrations and NAMES in migrations)
for m in migrations:
    if m < MIG:
        apply(m)
psql("select * from owner_set_github_user('123456', 'owner-login');")
TOK = sha("tok")
psql(f"select owner_session_start('{TOK}', '123456', 'owner-login', 'x');", role="service_role")
c = json.loads(psql(f"select owner_web_action('{TOK}', 'CREATE_LEAGUE', null, {q(json.dumps({'name': LEAGUE}))}::jsonb);", role="service_role"))
L, SECRET = c["league_id"], c["import_secret"]
with open(os.path.join(CAPTURE, "leagueteams.json"), encoding="utf-8") as f:
    TEAMS = f.read()
record("leagueteams", TEAMS)
psql(f"select owner_web_action('{TOK}', 'LOAD_TEAMS', '{L}', '{{}}'::jsonb);", role="service_role")
ext = {t["abbrName"]: t["teamId"] for t in json.loads(TEAMS)["leagueTeamInfoList"]}


def team(abbr):
    return psql(f"select id from league_teams where league_id = '{L}' and abbreviation = '{abbr}';")


OMH, KC, DET, JAX = team("OMH"), team("KC"), team("DET"), team("JAX")
psql(f"update league_teams set controlled_by = case when id in ('{OMH}', '{KC}') then 'USER' else 'CPU' end;")


def roster(week_players):
    for abbr, players in week_players.items():
        record(f"team/{ext[abbr]}/roster", json.dumps({"success": True, "rosterInfoList": [
            {"rosterId": r, "teamId": ext[abbr], "firstName": f, "lastName": l, "position": p, "playerBestOvr": o, "age": 25,
             "devTrait": 1, "capHit": 500, "contractYearsLeft": y, "yearsPro": 3, "contractLength": 3, "contractSalary": 1, "contractBonus": 0,
             "injuryRating": 90, "isOnPracticeSquad": False, "isOnIR": False, "isFreeAgent": False} for r, f, l, p, o, y in players]}))


OMAHA = [(101, "Marcus", "Bell", "QB", 90, 3), (102, "Roquan", "Smith", "MIKE", 91, 1), (103, "Tyler", "Smith", "CB", 78, 2), (104, "Ty", "Kicker", "K", 80, 2)]
roster({"OMH": OMAHA, "KC": [(201, "Rashad", "Jones", "WR", 88, 2)], "DET": [(301, "Marcus", "Bell", "WR", 75, 2)]})
with open(os.path.join(CAPTURE, "standings.json"), encoding="utf-8") as f:
    record("standings", f.read())
OLD = submit(OMH, DET, trade("UNFAIR", "User Team", release="v5.4"))
before = psql("select md5(string_agg(to_jsonb(t)::text, '|' order by trade_number)) from trades t;")
short = psql(f"select string_agg(nickname, ',' order by nickname) from league_teams where league_id = '{L}' and nickname in ('Phins','Pats','Jags','Bolts','G-Men','Pack','Vikes','Bucs','Niners');")

apply(MIG)
apply(NAMES)

# ---------------------------------------------------------------- nothing changes until a rule is on
check("no stored trade changes", psql("select md5(string_agg((to_jsonb(t) - 'rule_status' - 'rule_code')::text, '|' order by trade_number)) from trades t;") == before)
check("both rules start off", json.loads(psql(f"select league_rules('{LEAGUE}');", role="anon")) == {"captains": False, "verdicts": False, "captain_list": []})
T0 = submit(OMH, DET, trade("LEAGUE-BREAKING", "User Team"))
check("rules off: any verdict is still logged, with no rule result", rule(T0) == "-,-,UNREVIEWED")
check("the page before v5.5 still submits", bool(submit(OMH, DET, trade(release="v5.4"))))
check("a v5.5 page must use the league's ruleset", refused(OMH, DET, dict(trade(), ruleset_version="v5.2"), "uses Ruleset v5.3 now"))
bad, _ = psql(f"select league_rules_json('{L}');", role="anon", expect_error=True)
check("unknown league: no rules", psql("select coalesce(league_rules('Nope')::text, 'null');", role="anon") == "null" and bad)


# ---------------------------------------------------------------- settings
def rules(cap, ver, name="Commish", **k):
    return psql(f"select commissioner_set_league_rules('{L}', {cap}, {ver}, {q(name)});", role="service_role", **k)


out = json.loads(rules("false", "true"))
check("the verdict rule turns on by itself", out["verdicts"] is True and out["captains"] is False)
rules("false", "true")
check("audited once (saving the same thing isn't)", psql("select count(*) || ',' || min(details ->> 'verdicts_after') || ',' || min(actor_role) from audit_events where action = 'LEAGUE_SETTING_CHANGED' and details ->> 'setting' = 'league_rules';") == "1,true,COMMISSIONER")
check("a name is required", rules("true", "true", "  ", expect_error=True)[0])

# ---------------------------------------------------------------- verdicts, user vs CPU, from both sides
A, V = "ALLOWED", "VOTE"
for label, a, b, t, want in (
    ("FAIR", OMH, DET, trade(), "ALLOWED,FAIR,UNREVIEWED"),
    ("QUESTIONABLE, favors the CPU team", OMH, DET, trade("QUESTIONABLE", "CPU Team"), "ALLOWED,OVERPAY,UNREVIEWED"),
    ("QUESTIONABLE, favors the user team", OMH, DET, trade("QUESTIONABLE", "User Team"), "VOTE,FAVORS_USER,UNREVIEWED"),
    ("CPU team on the left: favors the user team on the right", DET, OMH, trade("QUESTIONABLE", "CPU Team"), "VOTE,FAVORS_USER,UNREVIEWED"),
    ("CPU team on the left: favors the CPU team", DET, OMH, trade("QUESTIONABLE", "User Team"), "ALLOWED,OVERPAY,UNREVIEWED"),
    ("two user teams, LEAGUE-BREAKING", OMH, KC, trade("LEAGUE-BREAKING", "User Team"), "ALLOWED,USER_TRADE,UNREVIEWED"),
):
    got = rule(submit(a, b, t))
    check(f"{label}: {want.split(',')[0]}", got == want, got)
n = psql("select count(*) from trades;")
for v in ("UNFAIR", "LEAGUE-BREAKING"):
    for f in ("User Team", "CPU Team"):
        check(f"{v} favoring the {f}: refused", refused(OMH, DET, trade(v, f), f"allow {v} trades with a CPU team"))
check("an unreadable favored side goes to a vote", rule(submit(OMH, DET, dict(trade("QUESTIONABLE", "x"), trade_intelligence=[]))).startswith("VOTE"))
check("... and nothing refused was saved", int(psql("select count(*) from trades;")) == int(n) + 1)

# ---------------------------------------------------------------- votes
W = submit(OMH, DET, trade("QUESTIONABLE", "User Team"))
hist = lambda tid: psql(f"select rule_status || ',' || review_status from league_trade_history('{LEAGUE}') where trade_id = '{tid}';", role="anon")
check("Trade History shows it waiting", hist(W) == "VOTE,UNREVIEWED")
review(W, "REVIEW")
check("reviewing it approves the vote", rule(W) == "APPROVED,FAVORS_USER,REVIEWED" and psql(f"select details ->> 'vote' from audit_events where trade_id = '{W}' and action = 'TRADE_REVIEWED';") == "APPROVED")
review(W, "CORRECT", trade("QUESTIONABLE", "User Team"))
check("a small correction keeps the approval", rule(W) == "APPROVED,FAVORS_USER,REVIEWED")
F = submit(OMH, DET, trade())
review(F, "REVIEW")
check("reviewing an allowed trade leaves the rule result", rule(F) == "ALLOWED,FAIR,REVIEWED")
review(F, "CORRECT", trade("QUESTIONABLE", "User Team"))
check("a correction that needs a vote waits for one", rule(F) == "VOTE,FAVORS_USER,UNREVIEWED")
review(F, "CORRECT", trade("UNFAIR", "User Team"))
check("a correction that breaks a rule is the commissioner's call", rule(F) == "OVERRIDE,VERDICT,REVIEWED")
review(F, "CORRECT", trade())
check("... and one that fixes it is allowed", rule(F) == "ALLOWED,FAIR,REVIEWED")
review(OLD, "CORRECT", dict(trade("LEAGUE-BREAKING", "User Team"), ruleset_version=psql(f"select ruleset_version from trades where id = '{OLD}';")))
check("a trade from before the rules stays outside them", rule(OLD) == "-,-,REVIEWED")
R = submit(OMH, DET, trade("QUESTIONABLE", "User Team"))
review(R, "REVERSE")
check("a failed vote is reversed", psql(f"select review_status from trades where id = '{R}';") == "REVERSED")

# ---------------------------------------------------------------- blocked trades logged by the commissioner
bad, err = submit(OMH, DET, trade("UNFAIR", "User Team"), "  ", "Commish", expect_error=True)
check("no reason: still refused", bad and "allow UNFAIR" in err)
O = submit(OMH, DET, trade("UNFAIR", "User Team"), "Already done in Madden", "Commish")
check("with a reason: logged", rule(O) == "OVERRIDE,VERDICT,UNREVIEWED")
check("... and audited", psql(f"select actor_role || ',' || administrator_name || ',' || reason || ',' || (details ->> 'rule') from audit_events where trade_id = '{O}' and action = 'BLOCKED_TRADE_LOGGED';") == "COMMISSIONER,Commish,Already done in Madden,VERDICT")
S = submit(OMH, DET, trade("UNFAIR", "User Team"), "Same", "Site owner")
check("the site owner is recorded as the owner", psql(f"select actor_role from audit_events where trade_id = '{S}' and action = 'BLOCKED_TRADE_LOGGED';") == "SITE_OWNER")
K = submit(OMH, DET, trade(), "Not needed", "Commish")
check("an allowed trade ignores the override", rule(K) == "ALLOWED,FAIR,UNREVIEWED" and psql(f"select count(*) from audit_events where trade_id = '{K}';") == "0")


# ---------------------------------------------------------------- captains
def captain(tid, side, rid, reason=None, **k):
    return psql(f"select commissioner_set_captain('{L}', '{tid}', '{side}', {rid if rid else 'null'}, {q(reason) if reason else 'null'}, 'Commish');", role="service_role", **k)


def captain_refused(words, *a, **k):
    bad, err = captain(*a, expect_error=True, **k)
    return bad and words in err


check("only user teams have captains", captain_refused("Only user teams", DET, "OFFENSE", 301))
check("a player from another team is refused", captain_refused("on this team", OMH, "OFFENSE", 201))
check("a defender can't be the offensive captain", captain_refused("offensive captain", OMH, "OFFENSE", 102))
check("a kicker can't be either", captain_refused("offensive captain", OMH, "OFFENSE", 104) and captain_refused("defensive captain", OMH, "DEFENSE", 104))
captain(OMH, "OFFENSE", 101)
got = json.loads(captain(OMH, "DEFENSE", 102))["captain_list"]
check("both captains, with rating and years left", [(x["side"], x["last_name"], x["position"], x["ovr"], x["years_left"], x["on_team"]) for x in got] == [("OFFENSE", "Bell", "QB", 90, 3, True), ("DEFENSE", "Smith", "LB", 91, 1, True)], got)
captain(OMH, "OFFENSE", 101)
check("audited once each", psql("select count(*) || ',' || string_agg(details ->> 'after', '/' order by details ->> 'side' desc) from audit_events where action = 'CAPTAIN_SET';") == "2,Marcus Bell/Roquan Smith")

QB, LB = player("Marcus Bell", "QB", "90", 101), player("Roquan Smith", "LB", "91", 102)
check("captain rule off: he can be traded", rule(submit(OMH, KC, trade(gives=[LB]))).startswith("ALLOWED"))
rules("true", "true")
check("the offensive captain is refused, by name", refused(OMH, DET, trade(gives=[QB]), "Marcus Bell is OMH's offensive captain"))
check("... between two user teams too", refused(OMH, KC, trade(gives=[LB]), "defensive captain"))
check("... when his team is on the right", refused(KC, OMH, trade(gets=[LB]), "defensive captain"))
check("... in a bigger package", refused(OMH, DET, trade(gives=[PICK, player("Tyler Smith", "CB", "78", 103), LB]), "defensive captain"))
for typed in ("roquan smith", "Smith", "R. Smith", "Roquon Smith", "Roquan Smith Jr."):
    check(f"typed as '{typed}': refused", refused(OMH, DET, trade(gives=[player(typed, "LB", "91")]), "defensive captain"))
check("no name, same position and OVR: refused", refused(OMH, DET, trade(gives=[player("", "LB", "91")]), "defensive captain"))
check("picked, then renamed by hand: refused", refused(OMH, DET, trade(gives=[player("Someone Else", "LB", "91", 102, ["name"])]), "defensive captain"))
for label, p in (("a teammate with the same last name, picked", player("Tyler Smith", "CB", "78", 103)), ("... or typed in full", player("Tyler Smith", "CB", "78")), ("an unnamed player who isn't him", player("", "LB", "80"))):
    check(f"{label}: allowed", rule(submit(OMH, DET, trade(gives=[p]))).startswith("ALLOWED"))
check("another team's player with a captain's name: allowed", rule(submit(OMH, DET, trade(gets=[player("Marcus Bell", "WR", "75", 301)]))).startswith("ALLOWED"))
check("a captain is checked before the verdict", refused(OMH, DET, trade("UNFAIR", "User Team", gives=[QB]), "offensive captain"))
C = submit(OMH, DET, trade(gives=[QB]), "League agreed", "Commish")
check("the commissioner can still log it", rule(C) == "OVERRIDE,CAPTAIN,UNREVIEWED")
psql(f"update league_teams set controlled_by = 'CPU' where id = '{OMH}';")
check("a team that turns CPU has no captains", rule(submit(KC, OMH, trade(gets=[QB]))).startswith("ALLOWED"))
psql(f"update league_teams set controlled_by = 'USER' where id = '{OMH}';")
rules("true", "false")
check("captains only: verdicts aren't checked", rule(submit(OMH, DET, trade("LEAGUE-BREAKING", "User Team"))) == "ALLOWED,-,UNREVIEWED" and refused(OMH, DET, trade(gives=[QB]), "offensive captain"))

# ---------------------------------------------------------------- a captain can't be replaced
check("a new captain is refused", captain_refused("can't be replaced", OMH, "DEFENSE", 103))
psql("update import_snapshots set last_received_at = now() - interval '11 minutes', first_received_at = now() - interval '1 day' where status = 'RECEIVING';")
psql(f"update leagues set current_snapshot_id = null where id = '{L}';")
roster({"OMH": [(101, "Marcus", "Bell", "QB", 88, 5), (103, "Tyler", "Smith", "CB", 78, 2)], "DET": [(102, "Roquan", "Smith", "MIKE", 91, 3)]})
got = {x["side"]: x for x in json.loads(psql(f"select league_rules('{LEAGUE}');", role="anon"))["captain_list"]}
check("one who re-signs stays captain, with his new contract", got["OFFENSE"]["on_team"] and got["OFFENSE"]["years_left"] == 5 and refused(OMH, DET, trade(gives=[QB]), "offensive captain"), got)
check("one who leaves shows as gone", got["DEFENSE"]["on_team"] is False, got)
check("... his spot can't be filled", captain_refused("can't be replaced", OMH, "DEFENSE", 103))
check("... and his new team can trade him", rule(submit(KC, DET, trade(gets=[LB]))).startswith("ALLOWED"))
captain(OMH, "DEFENSE", 103, "Picked the wrong Smith")
check("a mistake can be fixed with a reason, audited", psql("select reason || ',' || (details ->> 'before') || ',' || (details ->> 'after') from audit_events where action = 'CAPTAIN_SET' and reason is not null;") == "Picked the wrong Smith,Roquan Smith,Tyler Smith")
captain(OMH, "DEFENSE", None, "Never named one")
check("... or emptied", psql("select count(*) from team_captains;") == "1")

# ---------------------------------------------------------------- access
for role in ("anon", "authenticated"):
    blocked = [psql(x, role=role, expect_error=True)[0] for x in (
        "select * from team_captains;",
        f"select commissioner_set_league_rules('{L}', false, false, 'x');",
        f"select commissioner_set_captain('{L}', '{OMH}', 'OFFENSE', null, 'x', 'x');",
        f"select trade_rule_check('{L}', '{OMH}', '{DET}', '{{}}');",
        f"select * from submit_league_trade('{L}', '{OMH}', '{DET}', 'x', null, '{{}}'::jsonb, null, null, 'x', 'x');")]
    check(f"{role} can't read or change any of it directly", all(blocked), blocked)

# ---------------------------------------------------------------- team names
check("the test league had all nine shorthand names", short == "Bolts,Bucs,G-Men,Jags,Niners,Pack,Pats,Phins,Vikes", short)
FULL = {t["abbrName"]: t["displayName"] for t in json.loads(TEAMS)["leagueTeamInfoList"]}
names = lambda: dict(r.split("|") for r in psql(f"select abbreviation || '|' || nickname from league_teams where league_id = '{L}';").split("\n"))
check("every team has its full name, the custom team included", names() == FULL and FULL["OMH"] == "Bulls", names())
psql(f"select owner_web_action('{TOK}', 'LOAD_TEAMS', '{L}', '{{}}'::jsonb);", role="service_role")
check("loading teams again keeps them", names() == FULL)
moved = json.loads(TEAMS)
for t in moved["leagueTeamInfoList"]:
    t["teamId"] += 5000
    if t["abbrName"] == "JAX":
        t["abbrName"] = "JAC"
record("leagueteams", json.dumps(moved))
check("a team with a new ID and abbreviation is still matched by name", psql(f"select external_team_id from league_teams where id = '{JAX}';") == str(ext["JAX"] + 5000))

print(f"{sum(results)} / {len(results)} {'PASS' if all(results) else 'FAIL'}")
sys.exit(0 if all(results) else 1)
