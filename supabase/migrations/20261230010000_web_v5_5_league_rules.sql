-- Madden League Trade Calculator
-- Web Release v5.5: league rules. Ruleset v5.3 is unchanged: no value or verdict
-- moves. These rules say whether a league allows a trade.
--
-- Two settings per league, both off until its commissioner turns them on:
--   rule_captains: a user team's offensive and defensive captains can't be
--     traded. A captain who re-signs stays locked, and one who leaves isn't
--     replaced (a mistake can be fixed, with a reason, in the audit log).
--   rule_verdicts: user team vs CPU team. FAIR is allowed; QUESTIONABLE is
--     allowed when it favors the CPU team (an overpay) and needs a league vote
--     when it favors the user team; UNFAIR and LEAGUE-BREAKING aren't allowed.
--     Trades between two user teams are always allowed.
--
-- trades.rule_status: null (no rule was on), ALLOWED, VOTE (waiting for the
-- league), APPROVED (the vote passed), OVERRIDE (a blocked trade the
-- commissioner logged). Trades logged before this stay null.
--
-- Safe before the page and the functions: with both settings off nothing
-- changes, and every new parameter has a default.

alter table public.leagues
    add column rule_captains boolean not null default false,
    add column rule_verdicts boolean not null default false;

alter table public.trades
    add column rule_status text,
    add column rule_code text,
    add constraint trades_rule_status_allowed check (
        rule_status is null or rule_status in ('ALLOWED', 'VOTE', 'APPROVED', 'OVERRIDE'));

create table public.team_captains (
    league_id uuid not null references public.leagues(id),
    team_id uuid not null references public.league_teams(id),
    side text not null,
    roster_id bigint not null,
    first_name text not null default '',
    last_name text not null default '',
    position text,
    set_by text not null,
    set_at timestamptz not null default now(),
    primary key (league_id, team_id, side),
    constraint team_captains_side_allowed check (side in ('OFFENSE', 'DEFENSE'))
);
alter table public.team_captains enable row level security;
revoke all on table public.team_captains from public, anon, authenticated;
grant select, insert, update, delete on table public.team_captains to service_role;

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
            'LEAGUE_SETTING_CHANGED', 'FEEDBACK_MARKED',
            'CAPTAIN_SET', 'BLOCKED_TRADE_LOGGED'
        )
    );

-- ============================================================
-- 1. Captains
-- ============================================================

-- The export in use: the commissioner's choice, else the newest with rosters.
create or replace function public.league_export_in_use(p_league_id uuid)
returns uuid
language sql
stable
security definer
set search_path = public, pg_temp
as $$
    select coalesce(l.current_snapshot_id, (
        select x.id from import_snapshots x
        where x.league_id = l.id and x.status <> 'REJECTED'
          and exists (select 1 from player_history h where h.snapshot_id = x.id and h.team_id is not null)
        order by x.first_received_at desc limit 1))
    from leagues l where l.id = p_league_id;
$$;

-- Each captain as the export in use shows him. on_team = still on the roster,
-- IR or practice squad of the team that named him.
create or replace function public.league_captain_rows(p_league_id uuid)
returns table (
    team_id uuid, side text, roster_id bigint, first_name text, last_name text,
    "position" text, ovr integer, years_left integer, on_team boolean
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
    select c.team_id, c.side, c.roster_id, c.first_name, c.last_name,
           coalesce(p.pos, c.position), p.ovr, p.years_left, coalesce(p.on_team, false)
    from team_captains c
    left join lateral (
        select v5_position(h.position) as pos, h.ovr, nullif(h.contract_years_left, 0) as years_left,
               coalesce(league_team_of(c.league_id, h.team_id) = c.team_id, false)
               and player_status(h.team_id, h.is_free_agent, h.is_on_ir, h.is_on_practice_squad)
                   in ('ROSTER', 'IR', 'PRACTICE SQUAD') as on_team
        from player_history h
        where h.snapshot_id = league_export_in_use(c.league_id) and h.roster_id = c.roster_id
        order by h.received_at desc limit 1
    ) p on true
    where c.league_id = p_league_id;
$$;

-- Is this traded player that captain? A player chosen with the picker is
-- compared by his export ID. A typed one by name: the full name, last name only,
-- first initial and last name, or a small typo; with no name, by position and
-- OVR. league-mode.js (captainMatch) follows the same steps.
create or replace function public.captain_match(
    p_asset jsonb, p_roster_id bigint, p_first text, p_last text, p_position text, p_ovr integer
)
returns boolean
language plpgsql
immutable
set search_path = public, pg_temp
as $$
declare
    v_picked text := p_asset #>> '{source,roster_id}';
    v_key text := ledger_name_key(p_asset ->> 'name');
    v_full text := ledger_name_key(coalesce(p_first, '') || ' ' || coalesce(p_last, ''));
    v_last text := ledger_name_key(p_last);
begin
    if p_asset ->> 'type' = 'Draft Pick' then return false; end if;
    if v_picked = p_roster_id::text then return true; end if;
    if v_picked is not null and not coalesce(p_asset #> '{source,edited}' ? 'name', false) then return false; end if;
    if v_key is null then
        return coalesce(p_asset ->> 'pos' = p_position and p_asset ->> 'ovr' = p_ovr::text, false);
    end if;
    return coalesce(v_key = v_full or v_key = v_last
        or v_key = left(ledger_name_key(p_first), 1) || v_last
        or (length(v_key) >= 5 and ledger_levenshtein(v_full, v_key) <= 2), false);
end;
$$;

-- ============================================================
-- 2. The rule check
-- ============================================================

-- null when the league has no rules on. Otherwise { status, code, text }:
--   ALLOWED  FAIR | OVERPAY | USER_TRADE | null (captains only, no captain)
--   VOTE     FAVORS_USER
--   BLOCKED  CAPTAIN | VERDICT
-- The favored side is read from the snapshot's Fairness Score ("Favors User
-- Team" = the submitting team). user_team_assets is what the submitting team
-- receives, so the other team gives it. league-mode.js (ruleCheck) shows the
-- same result before the trade is submitted; this one decides.
create or replace function public.trade_rule_check(
    p_league_id uuid, p_submitting uuid, p_other uuid, p_trade jsonb
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
    v_captains boolean;
    v_verdicts boolean;
    v_sub_user boolean;
    v_other_user boolean;
    v_verdict text := p_trade ->> 'verdict';
    v_read text;
    v_favors_submitting boolean;
    v_hit record;
begin
    select l.rule_captains, l.rule_verdicts into v_captains, v_verdicts from leagues l where l.id = p_league_id;
    if not coalesce(v_captains or v_verdicts, false) then return null; end if;
    select t.controlled_by = 'USER' into v_sub_user from league_teams t where t.id = p_submitting;
    select t.controlled_by = 'USER' into v_other_user from league_teams t where t.id = p_other;

    if v_captains then
        select c.first_name, c.last_name, c.side, t.abbreviation into v_hit
        from (
            select a as asset, p_other as giver
            from jsonb_array_elements(case when jsonb_typeof(p_trade -> 'user_team_assets') = 'array' then p_trade -> 'user_team_assets' else '[]'::jsonb end) a
            union all
            select a, p_submitting
            from jsonb_array_elements(case when jsonb_typeof(p_trade -> 'cpu_team_assets') = 'array' then p_trade -> 'cpu_team_assets' else '[]'::jsonb end) a
        ) x
        join league_captain_rows(p_league_id) c on c.team_id = x.giver
        join league_teams t on t.id = c.team_id and t.controlled_by = 'USER'
        where captain_match(x.asset, c.roster_id, c.first_name, c.last_name, c.position, c.ovr)
        limit 1;
        if found then
            return jsonb_build_object('status', 'BLOCKED', 'code', 'CAPTAIN', 'text', format(
                '%s is %s''s %s captain, so he can''t be traded. If this is a different player, choose him with Pick a player.',
                trim(v_hit.first_name || ' ' || v_hit.last_name), v_hit.abbreviation,
                case v_hit.side when 'OFFENSE' then 'offensive' else 'defensive' end));
        end if;
    end if;

    if not v_verdicts then
        return jsonb_build_object('status', 'ALLOWED', 'code', null, 'text', '');
    end if;
    if coalesce(v_sub_user, false) = coalesce(v_other_user, false) then
        return jsonb_build_object('status', 'ALLOWED', 'code', 'USER_TRADE', 'text', 'Trades between two user teams are always allowed.');
    end if;
    if v_verdict = 'FAIR' then
        return jsonb_build_object('status', 'ALLOWED', 'code', 'FAIR', 'text', 'FAIR trades are allowed.');
    end if;
    if v_verdict = 'QUESTIONABLE' then
        select r ->> 'value' into v_read
        from jsonb_array_elements(case when jsonb_typeof(p_trade -> 'trade_intelligence') = 'array' then p_trade -> 'trade_intelligence' else '[]'::jsonb end) r
        where r ->> 'label' = 'FAIRNESS SCORE' limit 1;
        v_favors_submitting := case when v_read like '%Favors User Team%' then true when v_read like '%Favors CPU Team%' then false end;
        -- Favors the CPU team: an overpay. Unknown (never expected) goes to a vote.
        if v_favors_submitting is not null and v_favors_submitting <> v_sub_user then
            return jsonb_build_object('status', 'ALLOWED', 'code', 'OVERPAY', 'text', 'QUESTIONABLE, but it favors the CPU team, so it''s an allowed overpay.');
        end if;
        return jsonb_build_object('status', 'VOTE', 'code', 'FAVORS_USER', 'text', 'QUESTIONABLE and it favors the user team, so the league has to agree.');
    end if;
    return jsonb_build_object('status', 'BLOCKED', 'code', 'VERDICT', 'text',
        format('This league doesn''t allow %s trades with a CPU team.', coalesce(v_verdict, 'unrated')));
end;
$$;

-- ============================================================
-- 3. Reading the rules (members and the Commissioner area)
-- ============================================================

create or replace function public.league_rules_json(p_league_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
    select jsonb_build_object(
        'captains', l.rule_captains,
        'verdicts', l.rule_verdicts,
        'captain_list', coalesce((select jsonb_agg(to_jsonb(c) order by c.team_id, c.side desc) from league_captain_rows(l.id) c), '[]'::jsonb))
    from leagues l where l.id = p_league_id and l.status = 'ACTIVE';
$$;

create or replace function public.league_rules(p_name text)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
    select league_rules_json(l.id) from leagues l
    where l.status = 'ACTIVE' and l.name_key = league_name_key(p_name);
$$;

-- ============================================================
-- 4. Commissioner: settings and captains
-- ============================================================

create or replace function public.commissioner_set_league_rules(
    p_league_id uuid, p_captains boolean, p_verdicts boolean, p_commissioner_name text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_league leagues%rowtype;
    v_name text := trim(coalesce(p_commissioner_name, ''));
begin
    if p_captains is null or p_verdicts is null then
        raise exception using errcode = '22023', message = 'Choose on or off for each rule.';
    end if;
    if length(v_name) not between 1 and 60 then
        raise exception using errcode = '22023', message = 'Commissioner name must be 1 to 60 characters.';
    end if;
    select * into v_league from leagues l where l.id = p_league_id and l.status = 'ACTIVE' for update;
    if not found then
        raise exception using errcode = 'P0002', message = 'League not found.';
    end if;
    if v_league.rule_captains <> p_captains or v_league.rule_verdicts <> p_verdicts then
        update leagues set rule_captains = p_captains, rule_verdicts = p_verdicts where id = v_league.id;
        insert into audit_events (trade_id, trade_number, action, administrator_name, reason, league_id, actor_role, details)
        values (null, null, 'LEAGUE_SETTING_CHANGED', v_name, null, v_league.id, 'COMMISSIONER',
                jsonb_build_object('setting', 'league_rules',
                    'captains_before', v_league.rule_captains, 'captains_after', p_captains,
                    'verdicts_before', v_league.rule_verdicts, 'verdicts_after', p_verdicts));
    end if;
    return league_rules_json(p_league_id);
end;
$$;

-- The first choice for a spot is free. After that a captain can't be replaced;
-- only a mistake can be fixed, with a reason (p_roster_id null empties the spot).
create or replace function public.commissioner_set_captain(
    p_league_id uuid, p_team_id uuid, p_side text, p_roster_id bigint, p_reason text, p_commissioner_name text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_side text := upper(trim(coalesce(p_side, '')));
    v_reason text := nullif(trim(coalesce(p_reason, '')), '');
    v_name text := trim(coalesce(p_commissioner_name, ''));
    v_team league_teams%rowtype;
    v_old team_captains%rowtype;
    v_had boolean;
    v_after text;
    v_player record;
begin
    if v_side not in ('OFFENSE', 'DEFENSE') then
        raise exception using errcode = '22023', message = 'Choose the offensive or defensive captain.';
    end if;
    if length(v_name) not between 1 and 60 then
        raise exception using errcode = '22023', message = 'Commissioner name must be 1 to 60 characters.';
    end if;
    if length(v_reason) > 500 then
        raise exception using errcode = '22023', message = 'The reason must be 500 characters or fewer.';
    end if;
    select t.* into v_team from league_teams t join leagues l on l.id = t.league_id and l.status = 'ACTIVE'
    where t.id = p_team_id and t.league_id = p_league_id for update of t;
    if not found then
        raise exception using errcode = 'P0002', message = 'Team not found in this league.';
    end if;
    if v_team.controlled_by <> 'USER' then
        raise exception using errcode = '22023', message = 'Only user teams have captains.';
    end if;

    select * into v_old from team_captains c where c.league_id = p_league_id and c.team_id = p_team_id and c.side = v_side;
    v_had := found;
    if v_had and v_old.roster_id is not distinct from p_roster_id then
        return league_rules_json(p_league_id);
    end if;
    if v_had and v_reason is null then
        raise exception using errcode = '22023', message = 'A captain can''t be replaced. To fix a mistake, add a reason.';
    end if;
    if not v_had and p_roster_id is null then
        return league_rules_json(p_league_id);
    end if;

    if p_roster_id is null then
        delete from team_captains c where c.league_id = p_league_id and c.team_id = p_team_id and c.side = v_side;
    else
        select h.first_name, h.last_name, v5_position(h.position) as pos into v_player
        from player_history h
        where h.snapshot_id = league_export_in_use(p_league_id) and h.roster_id = p_roster_id
          and league_team_of(p_league_id, h.team_id) = p_team_id
          and player_status(h.team_id, h.is_free_agent, h.is_on_ir, h.is_on_practice_squad) in ('ROSTER', 'IR', 'PRACTICE SQUAD')
        order by h.received_at desc limit 1;
        if not found then
            raise exception using errcode = '22023', message = 'That player isn''t on this team in the current export.';
        end if;
        if v_side = 'OFFENSE' and v_player.pos not in ('QB', 'HB', 'FB', 'WR', 'TE', 'OT', 'IOL')
           or v_side = 'DEFENSE' and v_player.pos not in ('EDGE', 'DT', 'LB', 'CB', 'S') then
            raise exception using errcode = '22023', message = format('A %s can''t be the %s captain.', v_player.pos,
                case v_side when 'OFFENSE' then 'offensive' else 'defensive' end);
        end if;
        v_after := trim(coalesce(v_player.first_name, '') || ' ' || coalesce(v_player.last_name, ''));
        insert into team_captains (league_id, team_id, side, roster_id, first_name, last_name, position, set_by)
        values (p_league_id, p_team_id, v_side, p_roster_id, coalesce(v_player.first_name, ''), coalesce(v_player.last_name, ''), v_player.pos, v_name)
        on conflict (league_id, team_id, side) do update
        set roster_id = excluded.roster_id, first_name = excluded.first_name, last_name = excluded.last_name,
            position = excluded.position, set_by = excluded.set_by, set_at = now();
    end if;

    insert into audit_events (trade_id, trade_number, action, administrator_name, reason, league_id, actor_role, details)
    values (null, null, 'CAPTAIN_SET', v_name, v_reason, p_league_id, 'COMMISSIONER', jsonb_build_object(
        'team', v_team.abbreviation, 'side', v_side,
        'before', case when v_had then trim(v_old.first_name || ' ' || v_old.last_name) end,
        'after', v_after));
    return league_rules_json(p_league_id);
end;
$$;

-- ============================================================
-- 5. Submit: same as 20261129010000, plus the rules and the override
-- ============================================================

drop function public.submit_league_trade(uuid, uuid, uuid, text, text, jsonb, jsonb, jsonb);

create function public.submit_league_trade(
    p_league_id uuid,
    p_submitting_team_id uuid,
    p_other_team_id uuid,
    p_submitter_name text,
    p_submitter_note text,
    p_trade jsonb,
    p_posture jsonb default null,
    p_shadow jsonb default null,
    p_override_reason text default null,
    p_override_by text default null
)
returns table (trade_id uuid, trade_number bigint, accepted_at timestamptz)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_trade trades%rowtype;
    v_name text := trim(coalesce(p_submitter_name, ''));
    v_note text := nullif(trim(coalesce(p_submitter_note, '')), '');
    v_rule jsonb;
    v_override text := nullif(trim(coalesce(p_override_reason, '')), '');
    v_by text := nullif(trim(coalesce(p_override_by, '')), '');
begin
    if not exists (select 1 from leagues l where l.id = p_league_id and l.status = 'ACTIVE') then
        raise exception using errcode = 'P0002', message = 'League not found.';
    end if;

    if p_submitting_team_id is null or p_other_team_id is null
       or p_submitting_team_id = p_other_team_id then
        raise exception using errcode = '22023', message = 'Choose two different teams.';
    end if;

    if (select count(*) from league_teams t
        where t.league_id = p_league_id
          and t.id in (p_submitting_team_id, p_other_team_id)) <> 2 then
        raise exception using errcode = '22023', message = 'Both teams must belong to this league.';
    end if;

    if length(v_name) not between 1 and 60 then
        raise exception using errcode = '22023', message = 'Your name must be 1 to 60 characters.';
    end if;

    if v_note is not null and length(v_note) > 500 then
        raise exception using errcode = '22023', message = 'The note must be 500 characters or fewer.';
    end if;

    -- Web v4.0: the trade posture FYI shown when the trade was submitted.
    if p_posture is not null and (jsonb_typeof(p_posture) <> 'object' or length(p_posture::text) > 4000) then
        raise exception using errcode = '22023', message = 'The posture information is invalid.';
    end if;

    -- Web v4.5: the Ruleset v5.0 shadow result (never shown to members). A bad
    -- one is dropped rather than blocking the trade.
    if p_shadow is not null and (jsonb_typeof(p_shadow) <> 'object' or length(p_shadow::text) > 8000) then
        p_shadow := null;
    end if;

    -- Web v5.5: the league's own rules. A blocked trade is refused unless the
    -- commissioner (or site owner) logs it with a reason; accept-trade passes an
    -- override only after checking their session.
    v_rule := trade_rule_check(p_league_id, p_submitting_team_id, p_other_team_id, p_trade);
    if v_rule ->> 'status' = 'BLOCKED' then
        if v_override is null or v_by is null then
            raise exception using errcode = '22023', message = v_rule ->> 'text';
        end if;
        if length(v_override) > 500 or length(v_by) > 60 then
            raise exception using errcode = '22023', message = 'The reason must be 500 characters or fewer.';
        end if;
        v_rule := v_rule || jsonb_build_object('status', 'OVERRIDE');
    else
        v_override := null;
    end if;

    insert into trades (
        web_release, ruleset_version, user_team_assets, cpu_team_assets,
        user_raw_value, cpu_raw_value, user_adjusted_value, cpu_adjusted_value,
        adjusted_gap, verdict, evaluation_mode, protection_tier,
        required_target, fair_maximum, trade_intelligence, suggested_correction,
        league_id, submitting_team_id, other_team_id, review_status,
        submitter_name, submitter_note, current_revision, posture, shadow,
        rule_status, rule_code
    )
    values (
        p_trade ->> 'web_release',
        p_trade ->> 'ruleset_version',
        coalesce(p_trade -> 'user_team_assets', '[]'::jsonb),
        coalesce(p_trade -> 'cpu_team_assets', '[]'::jsonb),
        (p_trade ->> 'user_raw_value')::double precision,
        (p_trade ->> 'cpu_raw_value')::double precision,
        (p_trade ->> 'user_adjusted_value')::double precision,
        (p_trade ->> 'cpu_adjusted_value')::double precision,
        (p_trade ->> 'adjusted_gap')::double precision,
        p_trade ->> 'verdict',
        p_trade ->> 'evaluation_mode',
        p_trade ->> 'protection_tier',
        (p_trade ->> 'required_target')::double precision,
        (p_trade ->> 'fair_maximum')::double precision,
        coalesce(p_trade -> 'trade_intelligence', '[]'::jsonb),
        p_trade ->> 'suggested_correction',
        p_league_id, p_submitting_team_id, p_other_team_id, 'UNREVIEWED',
        v_name, v_note, 0, p_posture,
        case when p_shadow is null then null
             else p_shadow || jsonb_build_object('revision', 0, 'stored_at', now()) end,
        v_rule ->> 'status', v_rule ->> 'code'
    )
    returning * into v_trade;

    insert into trade_revisions (
        trade_id, revision, snapshot, web_release, ruleset_version, verdict,
        user_adjusted_value, cpu_adjusted_value, created_by_role, created_by_name
    )
    values (
        v_trade.id, 0, p_trade, v_trade.web_release, v_trade.ruleset_version, v_trade.verdict,
        v_trade.user_adjusted_value, v_trade.cpu_adjusted_value, 'MEMBER', v_name
    );

    perform insert_trade_assets(v_trade.id, 0, p_trade);

    -- Web v3.0: the trade's picks move to the receiving teams (or the whole
    -- submission fails with the reason).
    perform apply_trade_picks(v_trade.id, 0, v_name);

    if v_override is not null then
        insert into audit_events (trade_id, trade_number, action, administrator_name, reason, league_id, actor_role, details)
        values (v_trade.id, v_trade.trade_number, 'BLOCKED_TRADE_LOGGED', v_by, v_override, p_league_id, 'COMMISSIONER',
                jsonb_build_object('rule', v_rule ->> 'code', 'text', v_rule ->> 'text', 'verdict', v_trade.verdict));
    end if;

    return query select v_trade.id, v_trade.trade_number, v_trade.accepted_at;
end;
$$;

-- ============================================================
-- 6. Review: same as 20261127040000, plus the rules
-- ============================================================

create or replace function public.review_league_trade(
    p_league_id uuid,
    p_trade_id uuid,
    p_action text,
    p_commissioner_name text,
    p_reason text default null,
    p_trade jsonb default null
)
returns table (trade_id uuid, trade_number bigint, review_status text, current_revision integer)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_trade trades%rowtype;
    v_action text := upper(trim(coalesce(p_action, '')));
    v_name text := trim(coalesce(p_commissioner_name, ''));
    v_reason text := nullif(trim(coalesce(p_reason, '')), '');
    v_revision integer;
    v_rule jsonb;
    v_status text;
    v_review text := 'REVIEWED';
begin
    if v_action not in ('REVIEW', 'CORRECT', 'REVERSE') then
        raise exception using errcode = '22023', message = 'Unknown review action.';
    end if;

    if length(v_name) not between 1 and 60 then
        raise exception using errcode = '22023', message = 'Commissioner name is required.';
    end if;

    select * into v_trade
    from trades tr
    where tr.id = p_trade_id and tr.league_id = p_league_id
    for update;

    if not found then
        raise exception using errcode = 'P0002', message = 'Trade not found in this league.';
    end if;

    if v_trade.deleted_at is not null or v_trade.review_status = 'REVERSED' then
        raise exception using errcode = '22023', message = 'This trade has already been reversed.';
    end if;

    if v_action = 'REVIEW' then
        update trades tr
        set review_status = 'REVIEWED', reviewed_at = now(), reviewed_by = v_name,
            -- Web v5.5: reviewing a trade that waits for a league vote approves it.
            rule_status = case when tr.rule_status = 'VOTE' then 'APPROVED' else tr.rule_status end
        where tr.id = v_trade.id;

        insert into audit_events (trade_id, trade_number, action, administrator_name, reason, league_id, actor_role, details)
        values (v_trade.id, v_trade.trade_number, 'TRADE_REVIEWED', v_name, v_reason, p_league_id, 'COMMISSIONER',
                case when v_trade.rule_status = 'VOTE' then jsonb_build_object('vote', 'APPROVED') else '{}'::jsonb end);

    elsif v_action = 'CORRECT' then
        if v_reason is null then
            raise exception using errcode = '22023', message = 'A correction needs a reason.';
        end if;

        if p_trade is null or jsonb_typeof(p_trade) <> 'object' then
            raise exception using errcode = '22023', message = 'A correction needs the corrected trade.';
        end if;

        v_revision := v_trade.current_revision + 1;

        -- Picks: the old revision's go back first, then the new revision's move.
        perform undo_trade_picks(v_trade.id, v_trade.current_revision, 'TRADE_CORRECTED', v_name);

        insert into trade_revisions (
            trade_id, revision, snapshot, web_release, ruleset_version, verdict,
            user_adjusted_value, cpu_adjusted_value, created_by_role, created_by_name, reason
        )
        values (
            v_trade.id, v_revision, p_trade, p_trade ->> 'web_release', p_trade ->> 'ruleset_version',
            p_trade ->> 'verdict',
            (p_trade ->> 'user_adjusted_value')::double precision,
            (p_trade ->> 'cpu_adjusted_value')::double precision,
            'COMMISSIONER', v_name, v_reason
        );

        perform insert_trade_assets(v_trade.id, v_revision, p_trade);
        perform apply_trade_picks(v_trade.id, v_revision, v_name);

        -- Web v5.5: the league's rules again, for the corrected trade. A trade
        -- logged before the rules (rule_status null) stays outside them. A
        -- correction that now needs a vote waits for one, unless the league
        -- already approved the trade; one that breaks a rule is the
        -- commissioner's call, with the correction's reason.
        v_status := v_trade.rule_status;
        if v_status is not null then
            v_rule := trade_rule_check(p_league_id, v_trade.submitting_team_id, v_trade.other_team_id, p_trade);
            v_status := case
                when v_rule is null then v_trade.rule_status
                when v_rule ->> 'status' = 'BLOCKED' then 'OVERRIDE'
                when v_rule ->> 'status' = 'VOTE' and v_trade.rule_status = 'APPROVED' then 'APPROVED'
                else v_rule ->> 'status' end;
            if v_status = 'VOTE' then v_review := 'UNREVIEWED'; end if;
        end if;

        update trades tr
        set user_team_assets = coalesce(p_trade -> 'user_team_assets', '[]'::jsonb),
            cpu_team_assets = coalesce(p_trade -> 'cpu_team_assets', '[]'::jsonb),
            user_raw_value = (p_trade ->> 'user_raw_value')::double precision,
            cpu_raw_value = (p_trade ->> 'cpu_raw_value')::double precision,
            user_adjusted_value = (p_trade ->> 'user_adjusted_value')::double precision,
            cpu_adjusted_value = (p_trade ->> 'cpu_adjusted_value')::double precision,
            adjusted_gap = (p_trade ->> 'adjusted_gap')::double precision,
            verdict = p_trade ->> 'verdict',
            evaluation_mode = p_trade ->> 'evaluation_mode',
            protection_tier = p_trade ->> 'protection_tier',
            required_target = (p_trade ->> 'required_target')::double precision,
            fair_maximum = (p_trade ->> 'fair_maximum')::double precision,
            trade_intelligence = coalesce(p_trade -> 'trade_intelligence', '[]'::jsonb),
            suggested_correction = p_trade ->> 'suggested_correction',
            current_revision = v_revision,
            rule_status = v_status,
            rule_code = case when v_rule is null then tr.rule_code else v_rule ->> 'code' end,
            review_status = v_review,
            reviewed_at = case when v_review = 'REVIEWED' then now() end,
            reviewed_by = case when v_review = 'REVIEWED' then v_name end
        where tr.id = v_trade.id;

        insert into audit_events (trade_id, trade_number, action, administrator_name, reason, league_id, actor_role, details)
        values (v_trade.id, v_trade.trade_number, 'TRADE_CORRECTED', v_name, v_reason, p_league_id, 'COMMISSIONER',
                jsonb_build_object('revision', v_revision,
                                   'verdict_before', v_trade.verdict,
                                   'verdict_after', p_trade ->> 'verdict'));

    else -- REVERSE
        if v_reason is null then
            raise exception using errcode = '22023', message = 'Reversing a trade needs a reason.';
        end if;

        perform undo_trade_picks(v_trade.id, v_trade.current_revision, 'TRADE_REVERSED', v_name);

        update trades tr
        set review_status = 'REVERSED', deleted_at = now(), reversal_reason = v_reason,
            reviewed_at = now(), reviewed_by = v_name
        where tr.id = v_trade.id;

        insert into audit_events (trade_id, trade_number, action, administrator_name, reason, league_id, actor_role)
        values (v_trade.id, v_trade.trade_number, 'TRADE_REVERSED', v_name, v_reason, p_league_id, 'COMMISSIONER');
    end if;

    return query
    select tr.id, tr.trade_number, tr.review_status, tr.current_revision
    from trades tr where tr.id = v_trade.id;
end;
$$;

-- ============================================================
-- 7. Trade History: same as 20261130010000, plus the rule result
-- ============================================================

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
    pick_origins jsonb,
    rule_status text,
    rule_code text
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
        trade_pick_origins(tr.user_team_assets, tr.cpu_team_assets, tr.submitting_team_id, tr.other_team_id),
        tr.rule_status, tr.rule_code
    from trades tr
    join leagues l on l.id = tr.league_id
    left join league_teams st on st.id = tr.submitting_team_id
    left join league_teams ot on ot.id = tr.other_team_id
    where l.status = 'ACTIVE'
      and l.name_key = league_name_key(p_name)
      and tr.deleted_at is null
    order by tr.accepted_at desc;
$$;

-- Same as 20261229030000, plus Web v5.5.
create or replace function public.check_official_ruleset()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_official text;
begin
    if new.web_release in ('v5.0', 'v5.1', 'v5.2', 'v5.3', 'v5.4', 'v5.5') and new.league_id is not null and new.current_revision = 0 then
        select l.official_ruleset into v_official from leagues l where l.id = new.league_id;
        -- An older page only knows its own ruleset. accept-trade decides which
        -- pages are still accepted (v5.3 until the cleanup).
        if v_official is distinct from new.ruleset_version
           and not (v_official = 'v5.3' and (
               (new.web_release = 'v5.3' and new.ruleset_version = 'v5.2')
               or (new.web_release = 'v5.2' and new.ruleset_version = 'v5.1')
               or (new.web_release in ('v5.0', 'v5.1') and new.ruleset_version = 'v5.0'))) then
            raise exception using errcode = '22023',
                message = format('This league uses Ruleset %s now. Reload the page and submit again.', v_official);
        end if;
    end if;
    return new;
end;
$$;

-- ============================================================
-- 8. Access
-- ============================================================

revoke all on function public.league_export_in_use(uuid) from public, anon, authenticated;
revoke all on function public.league_captain_rows(uuid) from public, anon, authenticated;
revoke all on function public.captain_match(jsonb, bigint, text, text, text, integer) from public, anon, authenticated;
revoke all on function public.trade_rule_check(uuid, uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.league_rules_json(uuid) from public, anon, authenticated;
revoke all on function public.league_rules(text) from public, anon, authenticated;
revoke all on function public.commissioner_set_league_rules(uuid, boolean, boolean, text) from public, anon, authenticated;
revoke all on function public.commissioner_set_captain(uuid, uuid, text, bigint, text, text) from public, anon, authenticated;
revoke all on function public.submit_league_trade(uuid, uuid, uuid, text, text, jsonb, jsonb, jsonb, text, text) from public, anon, authenticated;
revoke all on function public.league_trade_history(text) from public, anon, authenticated;

grant execute on function public.league_rules(text) to anon, authenticated, service_role;
grant execute on function public.league_trade_history(text) to anon, authenticated, service_role;
grant execute on function public.league_rules_json(uuid) to service_role;
grant execute on function public.commissioner_set_league_rules(uuid, boolean, boolean, text) to service_role;
grant execute on function public.commissioner_set_captain(uuid, uuid, text, bigint, text, text) to service_role;
grant execute on function public.submit_league_trade(uuid, uuid, uuid, text, text, jsonb, jsonb, jsonb, text, text) to service_role;
