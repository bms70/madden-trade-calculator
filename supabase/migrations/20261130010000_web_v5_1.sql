-- Madden League Trade Calculator
-- Web Release v5.1 (minor). Ruleset v5.0 and v4.4, valuation.js and stored
-- trades are unchanged. Spec: docs/roadmap/v5/V5_WEB_V5.1_SPEC.md
--
-- * Automatic draft rollover (Q49, Q50): import history keeps each player's
--   rookie year and draft round. When a complete export shows 100 or more
--   rostered players whose rookie year is the current draft year, the draft
--   has happened: maybe_draft_rollover runs Draft complete (audited as SYSTEM,
--   with the export) and refits the contract curve from that export. It runs
--   lazily (the members' curve read, the Commissioner draft picks, the Owner
--   league list). The Draft complete button stays.
-- * Stale-export alert (Q51): leagues.export_stale_hours (default 72),
--   league_export_status(); the Owner sets it per league (SET_STALE_HOURS).
-- * Owner league list: the shadow tally (Q54) and the export status.
-- * Trade History: where each traded pick came from (pick_origins).
-- * League feedback (Q53): feedback.audience SITE / LEAGUE; the league's
--   commissioner sees and marks LEAGUE feedback; the owner sees everything.
-- * Submissions from Web Release v5.1 must use the league's official ruleset,
--   like v5.0.

-- ============================================================
-- 0. Audit actions
-- ============================================================

alter table public.audit_events
    drop constraint audit_events_action_allowed,
    add constraint audit_events_action_allowed check (
        action in (
            'TRADE_DELETED', 'TRADE_REVIEWED', 'TRADE_CORRECTED', 'TRADE_REVERSED',
            'LEAGUE_CREATED', 'LEAGUE_RENAMED', 'LEAGUE_STATUS_CHANGED',
            'COMMISSIONER_PASSWORD_SET', 'IMPORT_SECRET_ROTATED', 'TEAM_UPDATED',
            'CALENDAR_UPDATED', 'PICK_OWNERSHIP_CHANGED', 'SNAPSHOT_MARKED_CURRENT',
            'SNAPSHOT_REJECTED', 'PRE_LEAGUE_MIGRATION', 'PICKS_SET_UP', 'DRAFT_COMPLETED',
            'ROSTER_MOVE_HANDLED', 'TRADE_PLAYER_LINKED',
            'SHADOW_CALL', 'SHADOW_RECOMPUTED', 'CONTRACT_CURVE_FITTED',
            'RULESET_CHANGED', 'COMMISSIONER_OPENED_BY_OWNER',
            'LEAGUE_SETTING_CHANGED', 'FEEDBACK_MARKED'
        )
    );

-- ============================================================
-- 1. Import history: rookie year and draft round
-- ============================================================

alter table public.player_history
    add column rookie_year integer,
    add column draft_round integer;

-- Same as 20261127020000, plus rookieYear and draftRound.
create or replace function public.build_payload_history(p_payload_id uuid)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_payload import_payloads%rowtype;
    v_league_id uuid;
    v_route_team bigint;
    v_rows integer := 0;
begin
    select * into v_payload from import_payloads where id = p_payload_id;
    if not found then
        raise exception using errcode = 'P0002', message = 'No such payload.';
    end if;
    if v_payload.body is null then
        raise exception using errcode = '22023',
            message = 'Payload body was trimmed by retention; history cannot be built.';
    end if;

    select s.league_id into v_league_id from import_snapshots s where s.id = v_payload.snapshot_id;

    if v_payload.route ~ '^team/[0-9]+/roster$' or v_payload.route = 'freeagents/roster' then
        v_route_team := substring(v_payload.route from '^team/([0-9]+)/roster$')::bigint;

        -- A team roster must have a player list; a missing free-agent list means none.
        if v_payload.route <> 'freeagents/roster'
           and jsonb_typeof(v_payload.body -> 'rosterInfoList') is distinct from 'array' then
            raise exception using errcode = '22023', message = 'Roster payload has no rosterInfoList.';
        end if;

        delete from player_history where payload_id = p_payload_id;

        insert into player_history (
            payload_id, roster_id, league_id, snapshot_id, received_at,
            team_id, first_name, last_name, position, jersey_num,
            ovr, age, dev_trait, years_pro, cap_hit, contract_years_left,
            is_on_practice_squad, is_on_ir, is_active, is_free_agent,
            scheme_ovr, experience_points, skill_points, legacy_score,
            injury_rating, injury_type, injury_length,
            speed, acceleration, agility, strength, awareness, stamina, toughness,
            height, weight, birth_year, birth_month, birth_day,
            contract_length, contract_salary, contract_bonus,
            cap_release_penalty, cap_release_net_savings, re_sign_status,
            rookie_year, draft_round
        )
        select distinct on (import_int(p, 'rosterId'))
            p_payload_id, import_int(p, 'rosterId'), v_league_id, v_payload.snapshot_id, v_payload.received_at,
            case when v_payload.route = 'freeagents/roster' then null
                 else coalesce(import_int(p, 'teamId'), v_route_team) end,
            left(p ->> 'firstName', 60), left(p ->> 'lastName', 60), left(p ->> 'position', 8),
            import_int(p, 'jerseyNum'),
            import_int(p, 'playerBestOvr'), import_int(p, 'age'), import_int(p, 'devTrait'),
            import_int(p, 'yearsPro'), import_int(p, 'capHit'), import_int(p, 'contractYearsLeft'),
            import_bool(p, 'isOnPracticeSquad'), import_bool(p, 'isOnIR'),
            import_bool(p, 'isActive'),
            case when v_payload.route = 'freeagents/roster' then true else import_bool(p, 'isFreeAgent') end,
            import_int(p, 'playerSchemeOvr'), import_int(p, 'experiencePoints'),
            import_int(p, 'skillPoints'), import_int(p, 'legacyScore'),
            import_int(p, 'injuryRating'), import_int(p, 'injuryType'), import_int(p, 'injuryLength'),
            import_int(p, 'speedRating'), import_int(p, 'accelRating'), import_int(p, 'agilityRating'),
            import_int(p, 'strengthRating'), import_int(p, 'awareRating'), import_int(p, 'staminaRating'),
            import_int(p, 'toughRating'),
            import_int(p, 'height'), import_int(p, 'weight'),
            import_int(p, 'birthYear'), import_int(p, 'birthMonth'), import_int(p, 'birthDay'),
            import_int(p, 'contractLength'), import_int(p, 'contractSalary'), import_int(p, 'contractBonus'),
            import_int(p, 'capReleasePenalty'), import_int(p, 'capReleaseNetSavings'),
            import_int(p, 'reSignStatus'),
            import_int(p, 'rookieYear'), import_int(p, 'draftRound')
        from jsonb_array_elements(v_payload.body -> 'rosterInfoList') p
        where jsonb_typeof(p) = 'object' and import_int(p, 'rosterId') is not null;

        get diagnostics v_rows = row_count;

    elsif v_payload.route = 'standings' then
        if jsonb_typeof(v_payload.body -> 'teamStandingInfoList') <> 'array' then
            raise exception using errcode = '22023', message = 'Standings payload has no teamStandingInfoList.';
        end if;

        delete from team_history where payload_id = p_payload_id;

        insert into team_history (
            payload_id, team_id, league_id, snapshot_id, received_at,
            team_name, division_name, conference_name,
            season, season_index, stage_index, week,
            wins, losses, ties, win_pct, rank, prev_rank, seed, playoff_status,
            streak_raw, streak, team_ovr,
            pts_for, pts_against, net_pts, turnover_diff,
            cap_room, cap_spent, cap_available
        )
        select distinct on (import_int(s, 'teamId'))
            p_payload_id, import_int(s, 'teamId'), v_league_id, v_payload.snapshot_id, v_payload.received_at,
            left(s ->> 'teamName', 60), left(s ->> 'divisionName', 60), left(s ->> 'conferenceName', 20),
            import_int(s, 'calendarYear'), import_int(s, 'seasonIndex'), import_int(s, 'stageIndex'),
            import_int(s, 'weekIndex') + 1,
            import_int(s, 'totalWins'), import_int(s, 'totalLosses'), import_int(s, 'totalTies'),
            case when jsonb_typeof(s -> 'winPct') = 'number' then (s ->> 'winPct')::numeric end,
            import_int(s, 'rank'), import_int(s, 'prevRank'), import_int(s, 'seed'),
            import_int(s, 'playoffStatus'),
            import_int(s, 'winLossStreak'), decode_streak(import_int(s, 'winLossStreak')::integer),
            import_int(s, 'teamOvr'),
            import_int(s, 'ptsFor'), import_int(s, 'ptsAgainst'), import_int(s, 'netPts'), import_int(s, 'tODiff'),
            import_int(s, 'capRoom'), import_int(s, 'capSpent'), import_int(s, 'capAvailable')
        from jsonb_array_elements(v_payload.body -> 'teamStandingInfoList') s
        where jsonb_typeof(s) = 'object' and import_int(s, 'teamId') is not null;

        get diagnostics v_rows = row_count;

    elsif v_payload.route = 'leagueteams' then
        v_rows := map_league_team_ids(p_payload_id);

    else
        return 0;   -- other routes are not part of history (game stats: not now)
    end if;

    update import_payloads
    set history_status = 'DONE', history_error = null, history_built_at = now()
    where id = p_payload_id;

    return v_rows;
end;
$$;

-- ============================================================
-- 2. Automatic draft rollover
-- ============================================================

-- The newest complete export (burst closed, history built) that shows the
-- league's current draft class on rosters: 100+ rostered players whose rookie
-- year is the current draft year (a full draft adds 224). Null if none.
create or replace function public.draft_rollover_signal(p_league_id uuid)
returns table (snapshot_id uuid, received_at timestamptz, season integer, rookies integer)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
    select x.id, x.first_received_at, x.season, r.n
    from leagues l
    join import_snapshots x on x.league_id = l.id
    cross join lateral (
        select count(*)::integer as n
        from player_history h
        where h.snapshot_id = x.id
          and h.rookie_year = l.current_draft_year
          and h.team_id is not null
          and not coalesce(h.is_free_agent, false)
    ) r
    where l.id = p_league_id
      and l.status = 'ACTIVE'
      and l.current_draft_year is not null
      and x.status <> 'REJECTED'
      and (x.status <> 'RECEIVING' or x.last_received_at < now() - interval '10 minutes')
      and coalesce((x.diagnostics ->> 'complete')::boolean, false)
      and x.season is not null and x.season >= l.current_draft_year
      and r.n >= 100
    order by x.first_received_at desc
    limit 1;
$$;

-- The Web v3.0 hint now means the draft class is on rosters (it used to turn
-- true at the start of the new league year, before the draft).
create or replace function public.draft_rollover_due(p_league_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
    select exists (select 1 from draft_rollover_signal(p_league_id));
$$;

-- Runs Draft complete when the signal is there, once per draft year. Returns
-- the new current draft year, or null when nothing was due. A failure never
-- blocks the caller.
create or replace function public.maybe_draft_rollover(p_league_id uuid)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_year integer;
    v_signal record;
    v_new integer;
    v_event uuid;
begin
    select l.current_draft_year into v_year from leagues l
    where l.id = p_league_id and l.status = 'ACTIVE';
    if v_year is null then return null; end if;

    select * into v_signal from draft_rollover_signal(p_league_id);
    if v_signal.snapshot_id is null then return null; end if;

    begin
        -- The expected-year check inside stops a second rollover for the same draft.
        select r.current_draft_year into v_new
        from commissioner_draft_complete(p_league_id, v_year, 'Automatic (export)') r;
    exception when sqlstate '22023' then
        return null;
    end;

    select e.id into v_event from audit_events e
    where e.league_id = p_league_id and e.action = 'DRAFT_COMPLETED'
    order by e.occurred_at desc limit 1;
    update audit_events e
    set actor_role = 'SYSTEM',
        details = e.details || jsonb_build_object(
            'automatic', true, 'snapshot_id', v_signal.snapshot_id,
            'export_received_at', v_signal.received_at, 'rookies', v_signal.rookies)
    where e.id = v_event;

    -- The rookies are in this export, so the curve refits from it now.
    begin
        perform refit_contract_curve(p_league_id, v_signal.snapshot_id, 'AUTO', 'Automatic (after the draft)');
    exception when others then
        null;   -- the next complete export refits it (maybe_refit_contract_curve)
    end;
    return v_new;
end;
$$;

-- The newest Draft complete, for the Commissioner notice.
create or replace function public.league_last_rollover(p_league_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
    select jsonb_build_object(
        'draft_year', (e.details ->> 'draft_year')::integer,
        'new_current_draft_year', (e.details ->> 'new_current_draft_year')::integer,
        'occurred_at', e.occurred_at,
        'automatic', coalesce((e.details ->> 'automatic')::boolean, false),
        'export_received_at', e.details ->> 'export_received_at',
        'by', e.administrator_name)
    from audit_events e
    where e.league_id = p_league_id and e.action = 'DRAFT_COMPLETED'
    order by e.occurred_at desc
    limit 1;
$$;

-- Members' curve read: a due rollover first, then the refit check (as before).
create or replace function public.league_contract_curve(p_name text)
returns table (curve_id uuid, season integer, week integer, method text, fitted_at timestamptz, curve jsonb)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_league uuid;
begin
    select l.id into v_league from leagues l
    where l.status = 'ACTIVE' and l.name_key = league_name_key(p_name);
    if v_league is null then return; end if;
    begin
        perform maybe_draft_rollover(v_league);
    exception when others then
        null;
    end;
    begin
        perform maybe_refit_contract_curve(v_league);
    exception when others then
        -- A failed refit never blocks the page: the current curve still serves.
        null;
    end;
    return query
        select c.id, c.season, c.week, c.method, c.fitted_at, c.curve
        from contract_curves c where c.league_id = v_league and c.is_current;
end;
$$;

-- ============================================================
-- 3. Stale-export alert
-- ============================================================

alter table public.leagues
    add column export_stale_hours integer not null default 72,
    add constraint leagues_export_stale_hours_range check (export_stale_hours between 12 and 720);

-- The newest export and the newest complete one, and whether to warn: no
-- complete export within export_stale_hours, or the newest export finished
-- arriving incomplete.
create or replace function public.league_export_status(p_league_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
    with lg as (
        select l.id, l.export_stale_hours, l.import_secret_sha256 is not null as connected
        from leagues l where l.id = p_league_id
    ),
    newest as (
        select x.first_received_at, x.status,
               coalesce((x.diagnostics ->> 'complete')::boolean, false) as complete,
               (x.status <> 'RECEIVING' or x.last_received_at < now() - interval '10 minutes') as closed
        from import_snapshots x
        where x.league_id = p_league_id and x.status <> 'REJECTED'
        order by x.first_received_at desc limit 1
    ),
    complete as (
        select max(x.first_received_at) as at
        from import_snapshots x
        where x.league_id = p_league_id and x.status <> 'REJECTED'
          and coalesce((x.diagnostics ->> 'complete')::boolean, false)
    )
    select jsonb_build_object(
        'connected', lg.connected,
        'stale_hours', lg.export_stale_hours,
        'newest_export_at', n.first_received_at,
        'newest_complete', coalesce(n.complete, false),
        'newest_complete_at', c.at,
        'incomplete', coalesce(n.closed and not n.complete, false),
        'stale', lg.connected and (c.at is null or c.at < now() - make_interval(hours => lg.export_stale_hours)),
        'hours_since', case when c.at is null then null
                            else round(extract(epoch from now() - c.at) / 3600.0)::integer end)
    from lg
    left join newest n on true
    left join complete c on true;
$$;

-- Commissioner Draft picks panel: a due rollover first, then the notice and
-- the export status.
create or replace function public.commissioner_league_status(p_league_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
    begin
        perform maybe_draft_rollover(p_league_id);
    exception when others then
        null;
    end;
    return jsonb_build_object(
        'export', league_export_status(p_league_id),
        'last_rollover', league_last_rollover(p_league_id));
end;
$$;

-- ============================================================
-- 4. Shadow tally (Owner league list)
-- ============================================================

-- The Commissioner Shadow panel's tally: human-vs-CPU trades with a current
-- shadow result whose verdict differs, by call.
create or replace function public.league_shadow_tally(p_league_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
    with rows as (
        select s.verdict, s.call, s.shadow, s.current_revision,
               coalesce((select t ->> 'control' from jsonb_array_elements(case when jsonb_typeof(s.posture -> 'teams') = 'array' then s.posture -> 'teams' else '[]'::jsonb end) t where t ->> 'side' = 'A' limit 1), s.submitting_control) as ca,
               coalesce((select t ->> 'control' from jsonb_array_elements(case when jsonb_typeof(s.posture -> 'teams') = 'array' then s.posture -> 'teams' else '[]'::jsonb end) t where t ->> 'side' = 'B' limit 1), s.other_control) as cb
        from commissioner_shadow_list(p_league_id) s
    ),
    gate as (
        select * from rows
        where ((ca in ('USER', 'HUMAN') and cb = 'CPU') or (ca = 'CPU' and cb in ('USER', 'HUMAN')))
          and shadow is not null and (shadow ->> 'revision')::integer = current_revision
    ),
    differs as (
        select * from gate where shadow ->> 'verdict' is distinct from verdict
    )
    select jsonb_build_object(
        'compared', (select count(*) from gate),
        'differ', (select count(*) from differs),
        'v5_right', (select count(*) from differs where call = 'V5_RIGHT'),
        'v44_right', (select count(*) from differs where call = 'V44_RIGHT'),
        'neither', (select count(*) from differs where call = 'NEITHER'),
        'waiting', (select count(*) from differs where call is null));
$$;

drop function public.owner_web_leagues(text);

create function public.owner_web_leagues(p_token_sha256 text)
returns table (
    league_id uuid,
    league_name text,
    status text,
    official_ruleset text,
    password_set boolean,
    teams integer,
    human_teams integer,
    active_trades integer,
    unreviewed integer,
    snallabot_connected boolean,
    latest_export timestamptz,
    latest_export_status text,
    latest_export_complete boolean,
    created_at timestamptz,
    export_status jsonb,
    shadow_tally jsonb,
    current_draft_year integer
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_id uuid;
begin
    perform owner_session_require(p_token_sha256);
    for v_id in select l.id from leagues l where l.status = 'ACTIVE' loop
        begin
            perform maybe_draft_rollover(v_id);
        exception when others then
            null;
        end;
    end loop;
    return query
    select
        l.id,
        l.name,
        l.status,
        l.official_ruleset,
        l.commissioner_password_hash is not null,
        (select count(*)::integer from league_teams t where t.league_id = l.id),
        (select count(*)::integer from league_teams t where t.league_id = l.id and t.controlled_by = 'USER'),
        (select count(*)::integer from trades tr where tr.league_id = l.id and tr.deleted_at is null),
        (select count(*)::integer from trades tr
          where tr.league_id = l.id and tr.deleted_at is null and tr.review_status = 'UNREVIEWED'),
        l.import_secret_sha256 is not null,
        x.first_received_at,
        x.status,
        x.complete,
        l.created_at,
        league_export_status(l.id),
        case when l.status = 'ACTIVE' then league_shadow_tally(l.id) end,
        l.current_draft_year
    from leagues l
    left join lateral (
        select v.first_received_at, v.status, v.complete
        from import_snapshot_summary v
        where v.league_id = l.id
        order by v.first_received_at desc
        limit 1
    ) x on true
    order by l.created_at;
end;
$$;

-- ============================================================
-- 5. Trade History: where each traded pick came from
-- ============================================================

-- { pick_id: { year, round, original, own } } for the picks in a trade, from
-- the stored pick_id. own = the giving team's own pick. Picks logged before
-- tracking have no pick_id and aren't listed.
create or replace function public.trade_pick_origins(
    p_user_assets jsonb, p_cpu_assets jsonb, p_submitting uuid, p_other uuid
)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
    with assets as (
        -- Side A (user_team_assets) is what the submitting team receives: the other team gives it.
        select a ->> 'pick_id' as pick_id, p_other as giver
        from jsonb_array_elements(case when jsonb_typeof(p_user_assets) = 'array' then p_user_assets else '[]'::jsonb end) a
        union all
        select a ->> 'pick_id', p_submitting
        from jsonb_array_elements(case when jsonb_typeof(p_cpu_assets) = 'array' then p_cpu_assets else '[]'::jsonb end) a
    )
    select coalesce(jsonb_object_agg(p.id::text, jsonb_build_object(
               'year', p.draft_year, 'round', p.round, 'original', ot.abbreviation,
               'own', p.original_team_id = a.giver)), '{}'::jsonb)
    from assets a
    join draft_picks p on a.pick_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                      and p.id = a.pick_id::uuid
    join league_teams ot on ot.id = p.original_team_id;
$$;

drop function public.league_trade_history(text);

create function public.league_trade_history(p_name text)
returns table (
    trade_id uuid,
    trade_number bigint,
    accepted_at timestamptz,
    web_release text,
    ruleset_version text,
    review_status text,
    is_pre_league boolean,
    current_revision integer,
    submitter_name text,
    submitter_note text,
    reviewed_at timestamptz,
    submitting_team text,
    other_team text,
    user_team_assets jsonb,
    cpu_team_assets jsonb,
    user_raw_value double precision,
    cpu_raw_value double precision,
    user_adjusted_value double precision,
    cpu_adjusted_value double precision,
    adjusted_gap double precision,
    verdict text,
    evaluation_mode text,
    protection_tier text,
    required_target double precision,
    fair_maximum double precision,
    trade_intelligence jsonb,
    suggested_correction text,
    posture jsonb,
    pick_origins jsonb
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
    select
        tr.id, tr.trade_number, tr.accepted_at, tr.web_release, tr.ruleset_version,
        tr.review_status, tr.is_pre_league, tr.current_revision,
        tr.submitter_name, tr.submitter_note, tr.reviewed_at,
        st.city_name || ' ' || st.nickname,
        ot.city_name || ' ' || ot.nickname,
        tr.user_team_assets, tr.cpu_team_assets,
        tr.user_raw_value, tr.cpu_raw_value,
        tr.user_adjusted_value, tr.cpu_adjusted_value,
        tr.adjusted_gap, tr.verdict, tr.evaluation_mode, tr.protection_tier,
        tr.required_target, tr.fair_maximum, tr.trade_intelligence, tr.suggested_correction, tr.posture,
        trade_pick_origins(tr.user_team_assets, tr.cpu_team_assets, tr.submitting_team_id, tr.other_team_id)
    from trades tr
    join leagues l on l.id = tr.league_id
    left join league_teams st on st.id = tr.submitting_team_id
    left join league_teams ot on ot.id = tr.other_team_id
    where l.status = 'ACTIVE'
      and l.name_key = league_name_key(p_name)
      and tr.deleted_at is null
    order by tr.accepted_at desc;
$$;

-- ============================================================
-- 6. League feedback
-- ============================================================

alter table public.feedback
    add column audience text not null default 'SITE',
    add column league_status text,
    add column league_note text,
    add column league_marked_by text,
    add column league_marked_at timestamptz,
    add constraint feedback_audience_allowed check (audience in ('SITE', 'LEAGUE')),
    add constraint feedback_league_needs_league check (audience = 'SITE' or league_id is not null),
    add constraint feedback_league_status_allowed check (league_status is null or league_status in ('NEW', 'SEEN', 'DONE')),
    add constraint feedback_league_note_length check (league_note is null or length(league_note) <= 500);

drop function public.submit_feedback(text, text, text, text, text, jsonb, text);

-- As Web v5.0, plus who it's for: SITE (the owner) or LEAGUE (that league's
-- commissioner; needs a league). The owner sees both.
create function public.submit_feedback(
    p_kind text,
    p_message text,
    p_name text,
    p_league_name text,
    p_page_version text,
    p_trade jsonb,
    p_client text,
    p_audience text default 'SITE'
)
returns table (status text)
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
    v_kind text := upper(trim(coalesce(p_kind, '')));
    v_message text := trim(coalesce(p_message, ''));
    v_name text := nullif(trim(coalesce(p_name, '')), '');
    v_audience text := upper(trim(coalesce(p_audience, 'SITE')));
    v_client text;
    v_league uuid;
begin
    if not coalesce((select (value)::text = 'true' from site_settings where key = 'feedback_enabled'), false) then
        return query select 'OFF'::text;
        return;
    end if;
    if v_kind not in ('BUG', 'IDEA', 'OTHER') then
        raise exception using errcode = '22023', message = 'Choose Bug, Idea or Other.';
    end if;
    if v_audience not in ('SITE', 'LEAGUE') then
        raise exception using errcode = '22023', message = 'Choose who the feedback is for.';
    end if;
    if length(v_message) not between 1 and 1000 then
        raise exception using errcode = '22023', message = 'The message must be 1 to 1,000 characters.';
    end if;
    if v_name is not null and length(v_name) > 60 then
        raise exception using errcode = '22023', message = 'The name must be 60 characters or fewer.';
    end if;
    if p_client is null or length(p_client) not between 16 and 100 then
        raise exception using errcode = '22023', message = 'Feedback could not be sent from this browser.';
    end if;
    if p_trade is not null and (jsonb_typeof(p_trade) <> 'object' or length(p_trade::text) > 20000) then
        raise exception using errcode = '22023', message = 'The trade is too large to include.';
    end if;
    v_client := encode(digest(p_client, 'sha256'), 'hex');

    if (select count(*) from feedback f where f.client_sha256 = v_client and f.created_at > now() - interval '1 day') >= 5
       or (select count(*) from feedback f where f.created_at > now() - interval '1 day') >= 200 then
        return query select 'LIMIT'::text;
        return;
    end if;

    if p_league_name is not null and trim(p_league_name) <> '' then
        select l.id into v_league from leagues l where l.name_key = league_name_key(p_league_name);
    end if;
    if v_audience = 'LEAGUE' and v_league is null then
        raise exception using errcode = '22023', message = 'League feedback needs a league. Enter your league first.';
    end if;

    insert into feedback (league_id, kind, message, name, page_version, trade, client_sha256, audience, league_status)
    values (v_league, v_kind, v_message, v_name, left(p_page_version, 40), p_trade, v_client, v_audience,
            case when v_audience = 'LEAGUE' then 'NEW' end);
    return query select 'OK'::text;
end;
$$;

-- Commissioner: the league's feedback, newest first.
create or replace function public.commissioner_feedback(p_league_id uuid)
returns table (
    feedback_id uuid, created_at timestamptz, kind text, message text, name text,
    trade jsonb, status text, note text, marked_by text, marked_at timestamptz
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
    select f.id, f.created_at, f.kind, f.message, f.name, f.trade,
           coalesce(f.league_status, 'NEW'), f.league_note, f.league_marked_by, f.league_marked_at
    from feedback f
    join leagues l on l.id = f.league_id and l.status = 'ACTIVE'
    where f.league_id = p_league_id and f.audience = 'LEAGUE'
    order by f.created_at desc
    limit 300;
$$;

-- Commissioner: mark one league feedback New / Seen / Done, with a note.
-- The owner's own status on it is separate. Audited as FEEDBACK_MARKED (as
-- SITE_OWNER in a session the owner opened, like every commissioner action).
create or replace function public.commissioner_feedback_mark(
    p_league_id uuid, p_feedback_id uuid, p_status text, p_note text, p_commissioner_name text
)
returns table (feedback_id uuid, status text)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_name text := trim(coalesce(p_commissioner_name, ''));
    v_status text := upper(trim(coalesce(p_status, '')));
    v_note text := nullif(trim(coalesce(p_note, '')), '');
    v_id uuid;
begin
    if length(v_name) not between 1 and 60 then
        raise exception using errcode = '22023', message = 'Commissioner name must be 1 to 60 characters.';
    end if;
    if v_status not in ('NEW', 'SEEN', 'DONE') then
        raise exception using errcode = '22023', message = 'Status must be New, Seen or Done.';
    end if;
    if v_note is not null and length(v_note) > 500 then
        raise exception using errcode = '22023', message = 'The note must be 500 characters or fewer.';
    end if;

    update feedback f
    set league_status = v_status, league_note = v_note, league_marked_by = v_name,
        league_marked_at = now(), updated_at = now()
    where f.id = p_feedback_id and f.league_id = p_league_id and f.audience = 'LEAGUE'
    returning f.id into v_id;
    if v_id is null then
        raise exception using errcode = 'P0002', message = 'Feedback not found.';
    end if;

    insert into audit_events (trade_id, trade_number, action, administrator_name, reason, league_id, actor_role, details)
    values (null, null, 'FEEDBACK_MARKED', v_name, v_note, p_league_id, 'COMMISSIONER',
            jsonb_build_object('feedback_id', v_id, 'status', v_status));

    return query select v_id, v_status;
end;
$$;

-- ============================================================
-- 7. Owner actions: the stale-export setting, and feedback with its audience
-- ============================================================
-- The Web v5.0 function keeps every other action; the new one handles these
-- and passes the rest on.

alter function public.owner_web_action(text, text, uuid, jsonb) rename to web_v50_owner_action;

create function public.owner_web_action(
    p_token_sha256 text, p_action text, p_league_id uuid, p_args jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_action text := upper(coalesce(p_action, ''));
    v_args jsonb := coalesce(p_args, '{}'::jsonb);
    v_league leagues%rowtype;
    v_hours integer;
begin
    if v_action = 'FEEDBACK_LIST' then
        perform owner_session_require(p_token_sha256);
        return coalesce((
            select jsonb_agg(to_jsonb(x) order by x.created_at desc)
            from (
                select f.id, f.created_at, l.name as league_name, f.kind, f.message, f.name,
                       f.page_version, f.trade, f.status, f.owner_note, f.updated_at,
                       f.audience, f.league_status, f.league_note, f.league_marked_by
                from feedback f
                left join leagues l on l.id = f.league_id
                where (p_league_id is null or f.league_id = p_league_id)
                  and (nullif(v_args ->> 'kind', '') is null or f.kind = upper(v_args ->> 'kind'))
                  and (nullif(v_args ->> 'status', '') is null or f.status = upper(v_args ->> 'status'))
                  and (nullif(v_args ->> 'audience', '') is null or f.audience = upper(v_args ->> 'audience'))
                order by f.created_at desc
                limit 300
            ) x), '[]'::jsonb);
    elsif v_action = 'SET_STALE_HOURS' then
        perform owner_session_require(p_token_sha256);
        select * into v_league from leagues l where l.id = p_league_id;
        if not found then
            raise exception using errcode = 'P0002', message = 'League not found.';
        end if;
        if jsonb_typeof(v_args -> 'hours') <> 'number' then
            raise exception using errcode = '22023', message = 'Enter the hours as a number.';
        end if;
        v_hours := (v_args ->> 'hours')::numeric::integer;
        if v_hours not between 12 and 720 then
            raise exception using errcode = '22023', message = 'The warning time must be 12 to 720 hours.';
        end if;
        update leagues set export_stale_hours = v_hours where id = v_league.id;
        insert into audit_events (trade_id, trade_number, action, administrator_name, reason, league_id, actor_role, details)
        values (null, null, 'LEAGUE_SETTING_CHANGED', 'Site owner', null, v_league.id, 'SITE_OWNER',
                jsonb_build_object('setting', 'export_stale_hours', 'from', v_league.export_stale_hours, 'to', v_hours));
        return jsonb_build_object('export_stale_hours', v_hours, 'export', league_export_status(v_league.id));
    end if;
    return web_v50_owner_action(p_token_sha256, p_action, p_league_id, p_args);
end;
$$;

-- ============================================================
-- 8. Web Release v5.1 submissions use the league's official ruleset
-- ============================================================

create or replace function public.check_official_ruleset()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_official text;
begin
    if new.web_release in ('v5.0', 'v5.1') and new.league_id is not null and new.current_revision = 0 then
        select l.official_ruleset into v_official from leagues l where l.id = new.league_id;
        if v_official is distinct from new.ruleset_version then
            raise exception using errcode = '22023',
                message = format('This league uses Ruleset %s now. Reload the page and submit again.', v_official);
        end if;
    end if;
    return new;
end;
$$;

-- ============================================================
-- 9. Grants
-- ============================================================

-- Internal: called only from the functions above.
revoke all on function public.build_payload_history(uuid) from public, anon, authenticated;
grant execute on function public.build_payload_history(uuid) to service_role;
revoke all on function public.draft_rollover_signal(uuid) from public, anon, authenticated, service_role;
revoke all on function public.maybe_draft_rollover(uuid) from public, anon, authenticated, service_role;
revoke all on function public.league_last_rollover(uuid) from public, anon, authenticated, service_role;
revoke all on function public.league_export_status(uuid) from public, anon, authenticated, service_role;
revoke all on function public.league_shadow_tally(uuid) from public, anon, authenticated, service_role;
revoke all on function public.trade_pick_origins(jsonb, jsonb, uuid, uuid) from public, anon, authenticated, service_role;
revoke all on function public.web_v50_owner_action(text, text, uuid, jsonb) from public, anon, authenticated, service_role;
revoke all on function public.check_official_ruleset() from public, anon, authenticated;

-- Functions (service role)
revoke all on function public.draft_rollover_due(uuid) from public, anon, authenticated;
grant execute on function public.draft_rollover_due(uuid) to service_role;
revoke all on function public.commissioner_league_status(uuid) from public, anon, authenticated;
grant execute on function public.commissioner_league_status(uuid) to service_role;
revoke all on function public.owner_web_leagues(text) from public, anon, authenticated;
grant execute on function public.owner_web_leagues(text) to service_role;
revoke all on function public.owner_web_action(text, text, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.owner_web_action(text, text, uuid, jsonb) to service_role;
revoke all on function public.commissioner_feedback(uuid) from public, anon, authenticated;
grant execute on function public.commissioner_feedback(uuid) to service_role;
revoke all on function public.commissioner_feedback_mark(uuid, uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.commissioner_feedback_mark(uuid, uuid, text, text, text) to service_role;

-- Members' pages
revoke all on function public.league_trade_history(text) from public, anon, authenticated;
grant execute on function public.league_trade_history(text) to anon, authenticated, service_role;
revoke all on function public.league_contract_curve(text) from public, anon, authenticated;
grant execute on function public.league_contract_curve(text) to anon, authenticated, service_role;
revoke all on function public.submit_feedback(text, text, text, text, text, jsonb, text, text) from public, anon, authenticated;
grant execute on function public.submit_feedback(text, text, text, text, text, jsonb, text, text) to anon, authenticated, service_role;
