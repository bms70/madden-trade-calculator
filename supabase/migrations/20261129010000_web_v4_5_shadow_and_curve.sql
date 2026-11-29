-- Madden League Trade Calculator
-- Web Release v4.5 (Phase 8): Ruleset v5.0 shadow mode and the contract curve
-- Ruleset v4.4 and valuation.js remain official and unchanged.
--
-- * Shadow mode: each League submission also stores what the Ruleset v5.0
--   candidate (valuation-v5.js) made of the trade, in trades.shadow. Members
--   never see it. The commissioner's Shadow list compares it with v4.4 and
--   records a call per trade (v4.4 right / v5.0 right / neither), tied to the
--   trade's revision. Recompute stores a fresh result (older trades, after a
--   correction or a refit); a newer revision clears the old call.
--   Audited: SHADOW_CALL, SHADOW_RECOMPUTED.
-- * Contract curve (Ruleset v5.0 candidate, contract value): league data in
--   contract_curves, one current row per league, earlier rows kept. Seeded
--   from the 2027 week 9 fit (docs/roadmap/v5/data/contract-curve-2027-wk9.json).
--   Refit automatically on the first complete export after Draft complete:
--   the S-curve shape is held, and each position/group's offset and spread
--   are refit from the export. Audited: CONTRACT_CURVE_FITTED.
--   owner_contract_curve_check / owner_refit_contract_curve: owner SQL.
-- Backward compatible: v4.0 pages keep working (shadow is optional).

-- ============================================================
-- 1. Audit actions, shadow column, calls, curves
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
            'SHADOW_CALL', 'SHADOW_RECOMPUTED', 'CONTRACT_CURVE_FITTED'
        )
    );

alter table public.trades add column shadow jsonb;

-- The latest call on a trade's shadow result. It counts only while its
-- revision is the trade's current revision (a correction makes it stale).
create table public.shadow_calls (
    trade_id uuid primary key references public.trades(id),
    revision integer not null,
    call text not null,
    note text,
    called_by text not null,
    called_at timestamptz not null default now(),
    constraint shadow_calls_call_allowed check (call in ('V44_RIGHT', 'V5_RIGHT', 'NEITHER')),
    constraint shadow_calls_note_length check (note is null or length(note) <= 300)
);

create table public.contract_curves (
    id uuid primary key default gen_random_uuid(),
    league_id uuid not null references public.leagues(id),
    season integer,
    week integer,
    source_snapshot_id uuid references public.import_snapshots(id),
    source_received_at timestamptz,
    method text not null,
    players integer,
    curve jsonb not null,
    is_current boolean not null default true,
    fitted_at timestamptz not null default now(),
    fitted_by text not null,
    constraint contract_curves_method_allowed check (method in ('SEED', 'AUTO', 'MANUAL')),
    constraint contract_curves_curve_object check (jsonb_typeof(curve) = 'object')
);

create unique index contract_curves_one_current on public.contract_curves (league_id) where is_current;

-- ============================================================
-- 2. Contract curve: fitting
-- ============================================================

-- Ruleset v5.0 positions: the v4.4 mapping plus long snappers.
create or replace function public.v5_position(p_position text)
returns text
language sql
immutable
set search_path = public, pg_temp
as $$
    select coalesce(v44_position(p_position), case when upper(p_position) = 'LS' then 'LS' end);
$$;

-- Fits each position / group's offset and spread against a held S-curve shape
-- {L, U, k, m}, from one export's players:
--   residual = ln(cap hit $M) - (L + (U - L) / (1 + e^(-k (OVR - m))))
--   offset   = mean residual,  spread = max(0.3, root-mean-square of (residual - offset))
-- Group: rookie (0 years pro) or veteran (1+). Players with a cap hit and OVR,
-- in the given roster statuses. Returns the curve JSON (same shape as
-- contract-curve-2027-wk9.json) plus sd_sample per group for checking.
create or replace function public.contract_curve_fit(
    p_snapshot_id uuid, p_shape jsonb, p_statuses text[] default array['ROSTER']
)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
    with s as (
        select (p_shape ->> 'L')::double precision as l, (p_shape ->> 'U')::double precision as u,
               (p_shape ->> 'k')::double precision as k, (p_shape ->> 'm')::double precision as m
    ),
    p as (
        select v5_position(h.position) as pos,
               case when h.years_pro = 0 then 'rookie' else 'veteran' end as grp,
               ln(h.cap_hit / 100.0) - (s.l + (s.u - s.l) / (1 + exp(-s.k * (h.ovr - s.m)))) as r
        from player_history h cross join s
        where h.snapshot_id = p_snapshot_id
          and player_status(h.team_id, h.is_free_agent, h.is_on_ir, h.is_on_practice_squad) = any (p_statuses)
          and h.cap_hit > 0 and h.ovr is not null and v5_position(h.position) is not null
    ),
    g as (
        select pos, grp, count(*)::integer as n, avg(r) as offset_,
               sqrt(avg(r * r) - avg(r) * avg(r)) as sd_pop,
               stddev_samp(r) as sd_samp
        from p group by pos, grp
    ),
    info as (
        select x.season, x.week, (select count(*)::integer from p) as players
        from import_snapshots x where x.id = p_snapshot_id
    )
    select jsonb_build_object(
        'description', 'Ruleset v5.0 candidate contract curve, refit from one export with the S-curve shape held (contract_curve_fit).',
        'fitted_from', jsonb_build_object('season', info.season, 'week', info.week, 'players', info.players),
        'shape', p_shape,
        'groups', coalesce((select jsonb_object_agg(g.pos || '|' || g.grp, jsonb_build_object(
                    'offset', round(g.offset_::numeric, 4),
                    'spread', round(greatest(0.3, coalesce(g.sd_pop, 0))::numeric, 4),
                    'n', g.n,
                    'sd_sample', round(coalesce(g.sd_samp, 0)::numeric, 4))) from g), '{}'::jsonb))
    from info;
$$;

-- Stores a new current curve for the league, fitted from p_snapshot_id with
-- the current curve's shape. Returns the new curve's id.
create or replace function public.refit_contract_curve(
    p_league_id uuid, p_snapshot_id uuid, p_method text, p_actor text
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_shape jsonb;
    v_curve jsonb;
    v_snap import_snapshots%rowtype;
    v_id uuid;
begin
    select c.curve -> 'shape' into v_shape from contract_curves c
    where c.league_id = p_league_id and c.is_current;
    if v_shape is null then
        raise exception using errcode = '22023', message = 'This league has no contract curve to refit.';
    end if;
    select * into v_snap from import_snapshots x where x.id = p_snapshot_id and x.league_id = p_league_id;
    if not found then
        raise exception using errcode = 'P0002', message = 'Export not found in this league.';
    end if;

    v_curve := contract_curve_fit(p_snapshot_id, v_shape);
    if coalesce((v_curve #>> '{fitted_from,players}')::integer, 0) < 500 then
        raise exception using errcode = '22023', message = 'That export has too few players to fit a curve.';
    end if;

    update contract_curves set is_current = false where league_id = p_league_id and is_current;
    insert into contract_curves (league_id, season, week, source_snapshot_id, source_received_at,
                                 method, players, curve, fitted_by)
    values (p_league_id, v_snap.season, v_snap.week, v_snap.id, v_snap.first_received_at, p_method,
            (v_curve #>> '{fitted_from,players}')::integer, v_curve, p_actor)
    returning id into v_id;

    insert into audit_events (trade_id, trade_number, action, administrator_name, reason, league_id, actor_role, details)
    values (null, null, 'CONTRACT_CURVE_FITTED', p_actor, null, p_league_id,
            case when p_method = 'AUTO' then 'SYSTEM' else 'SITE_OWNER' end,
            jsonb_build_object('curve_id', v_id, 'method', p_method, 'season', v_snap.season,
                               'week', v_snap.week, 'players', (v_curve #>> '{fitted_from,players}')::integer));
    return v_id;
end;
$$;

-- Automatic refit: after Draft complete (the newest DRAFT_COMPLETED event),
-- the first complete export received after it refits the curve, once.
create or replace function public.maybe_refit_contract_curve(p_league_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_draft timestamptz;
    v_current contract_curves%rowtype;
    v_snapshot uuid;
begin
    select max(e.occurred_at) into v_draft from audit_events e
    where e.league_id = p_league_id and e.action = 'DRAFT_COMPLETED';
    if v_draft is null then return null; end if;

    select * into v_current from contract_curves c where c.league_id = p_league_id and c.is_current;
    if not found or v_current.fitted_at >= v_draft then return null; end if;

    select x.id into v_snapshot from import_snapshots x
    where x.league_id = p_league_id
      and x.first_received_at > v_draft
      and x.status <> 'REJECTED'
      -- The export has finished arriving (its burst closed: 10 minutes quiet).
      and (x.status <> 'RECEIVING' or x.last_received_at < now() - interval '10 minutes')
      and coalesce((x.diagnostics ->> 'complete')::boolean, false)
      and exists (select 1 from player_history h where h.snapshot_id = x.id)
    order by x.first_received_at
    limit 1;
    if v_snapshot is null then return null; end if;

    return refit_contract_curve(p_league_id, v_snapshot, 'AUTO', 'Automatic (after Draft complete)');
end;
$$;

-- Members' page: the league's current curve (refitting first if one is due).
-- The curve isn't private: it's the league's usual pay by position and OVR.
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

-- Owner SQL: compare a refit from an export with the league's current curve
-- (read only), e.g. to confirm the method against the seed.
create or replace function public.owner_contract_curve_check(
    p_name text, p_season integer, p_week integer, p_statuses text[] default array['ROSTER']
)
returns table (grp text, n_now integer, n_fit integer, offset_now double precision, offset_fit double precision,
               spread_now double precision, spread_fit double precision, sd_sample double precision)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_league uuid;
    v_current jsonb;
    v_snapshot uuid;
    v_fit jsonb;
begin
    select l.id into v_league from leagues l where l.name_key = league_name_key(p_name);
    if v_league is null then raise exception 'League not found.'; end if;
    select c.curve into v_current from contract_curves c where c.league_id = v_league and c.is_current;
    if v_current is null then raise exception 'This league has no contract curve.'; end if;
    select h.snapshot_id into v_snapshot from player_history h
    join import_snapshots x on x.id = h.snapshot_id
    where h.league_id = v_league and x.season = p_season and x.week = p_week and x.status <> 'REJECTED'
    order by x.first_received_at desc limit 1;
    if v_snapshot is null then raise exception 'No export for that season and week.'; end if;
    v_fit := contract_curve_fit(v_snapshot, v_current -> 'shape', p_statuses);
    return query
        select k,
               (v_current #>> array['groups', k, 'n'])::integer,
               (v_fit #>> array['groups', k, 'n'])::integer,
               (v_current #>> array['groups', k, 'offset'])::double precision,
               (v_fit #>> array['groups', k, 'offset'])::double precision,
               (v_current #>> array['groups', k, 'spread'])::double precision,
               (v_fit #>> array['groups', k, 'spread'])::double precision,
               (v_fit #>> array['groups', k, 'sd_sample'])::double precision
        from (select jsonb_object_keys(v_current -> 'groups') as k
              union select jsonb_object_keys(v_fit -> 'groups')) keys
        order by k;
end;
$$;

-- Owner SQL: refit now from a given export (Owner mode adds a button later).
create or replace function public.owner_refit_contract_curve(p_name text, p_season integer, p_week integer)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_league uuid;
    v_snapshot uuid;
begin
    select l.id into v_league from leagues l where l.name_key = league_name_key(p_name);
    if v_league is null then raise exception 'League not found.'; end if;
    select x.id into v_snapshot from import_snapshots x
    where x.league_id = v_league and x.season = p_season and x.week = p_week and x.status <> 'REJECTED'
      and exists (select 1 from player_history h where h.snapshot_id = x.id)
    order by x.first_received_at desc limit 1;
    if v_snapshot is null then raise exception 'No export for that season and week.'; end if;
    return refit_contract_curve(v_league, v_snapshot, 'MANUAL', 'Owner');
end;
$$;

-- ============================================================
-- 3. Seed: the 2027 week 9 fit, for every active league that has an export
--    (docs/roadmap/v5/data/contract-curve-2027-wk9.json, groups unchanged)
-- ============================================================

insert into contract_curves (league_id, season, week, method, players, curve, fitted_by)
select l.id, 2027, 9, 'SEED', 1698, $seed${
  "description": "Ruleset v5.0 candidate contract curve (Phase 7). Fitted 2026-11-28 from the league's current export (season 2027, week 9): 1,698 rostered players. 'usual' cap hit ($M) = exp(L + (U - L) / (1 + exp(-k * (OVR - m))) + offset[position|group]); 'spread' is the typical distance in log terms. Group: rookie = 0 years pro, veteran = 1+. Groups with fewer than 10 players use their position's combined offset and spread. Refit at Draft complete each season.",
  "fitted_from": {
    "season": 2027,
    "week": 9,
    "players": 1698
  },
  "shape": {
    "L": -0.02317,
    "U": 3.46316,
    "k": 0.15105,
    "m": 82.85135
  },
  "groups": {
    "CB|rookie": {
      "offset": -0.1459,
      "spread": 0.3,
      "n": 18
    },
    "CB|veteran": {
      "offset": -0.1468,
      "spread": 0.5757,
      "n": 144
    },
    "DT|rookie": {
      "offset": -0.1038,
      "spread": 0.4191,
      "n": 15
    },
    "DT|veteran": {
      "offset": -0.2234,
      "spread": 0.5685,
      "n": 114
    },
    "EDGE|rookie": {
      "offset": 0.1376,
      "spread": 0.4706,
      "n": 26
    },
    "EDGE|veteran": {
      "offset": -0.1507,
      "spread": 0.7055,
      "n": 127
    },
    "FB|rookie": {
      "offset": 0.239,
      "spread": 0.4982,
      "n": 7
    },
    "FB|veteran": {
      "offset": -0.3632,
      "spread": 0.3691,
      "n": 22
    },
    "HB|rookie": {
      "offset": -0.2141,
      "spread": 0.3117,
      "n": 22
    },
    "HB|veteran": {
      "offset": -0.3329,
      "spread": 0.4893,
      "n": 80
    },
    "IOL|rookie": {
      "offset": -0.0691,
      "spread": 0.3763,
      "n": 38
    },
    "IOL|veteran": {
      "offset": -0.072,
      "spread": 0.5614,
      "n": 172
    },
    "K|rookie": {
      "offset": 0.9485,
      "spread": 0.3,
      "n": 1
    },
    "K|veteran": {
      "offset": -0.1045,
      "spread": 0.451,
      "n": 32
    },
    "LB|rookie": {
      "offset": 0.194,
      "spread": 0.4953,
      "n": 35
    },
    "LB|veteran": {
      "offset": -0.2505,
      "spread": 0.5069,
      "n": 148
    },
    "LS|rookie": {
      "offset": 0.1412,
      "spread": 0.365,
      "n": 12
    },
    "LS|veteran": {
      "offset": 0.4158,
      "spread": 0.6184,
      "n": 23
    },
    "OT|rookie": {
      "offset": 0.0983,
      "spread": 0.4481,
      "n": 28
    },
    "OT|veteran": {
      "offset": 0.1597,
      "spread": 0.6653,
      "n": 121
    },
    "P|rookie": {
      "offset": -0.1444,
      "spread": 0.3,
      "n": 3
    },
    "P|veteran": {
      "offset": -0.1005,
      "spread": 0.6051,
      "n": 31
    },
    "QB|rookie": {
      "offset": 0.1031,
      "spread": 0.3182,
      "n": 18
    },
    "QB|veteran": {
      "offset": 0.4754,
      "spread": 0.6172,
      "n": 64
    },
    "S|rookie": {
      "offset": 0.2033,
      "spread": 0.4805,
      "n": 12
    },
    "S|veteran": {
      "offset": -0.4981,
      "spread": 0.4183,
      "n": 125
    },
    "TE|rookie": {
      "offset": 0.0615,
      "spread": 0.4869,
      "n": 13
    },
    "TE|veteran": {
      "offset": 0.0396,
      "spread": 0.5034,
      "n": 80
    },
    "WR|rookie": {
      "offset": -0.0063,
      "spread": 0.5444,
      "n": 22
    },
    "WR|veteran": {
      "offset": -0.291,
      "spread": 0.5988,
      "n": 145
    }
  }
}$seed$::jsonb, 'Seed (Phase 7 fit)'
from leagues l
where l.status = 'ACTIVE'
  and exists (select 1 from import_snapshots x where x.league_id = l.id)
  and not exists (select 1 from contract_curves c where c.league_id = l.id);

-- ============================================================
-- 4. Submit: same as 20261127050000, plus the shadow result
-- ============================================================

drop function public.submit_league_trade(uuid, uuid, uuid, text, text, jsonb, jsonb);

create function public.submit_league_trade(
    p_league_id uuid,
    p_submitting_team_id uuid,
    p_other_team_id uuid,
    p_submitter_name text,
    p_submitter_note text,
    p_trade jsonb,
    p_posture jsonb default null,
    p_shadow jsonb default null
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

    insert into trades (
        web_release, ruleset_version, user_team_assets, cpu_team_assets,
        user_raw_value, cpu_raw_value, user_adjusted_value, cpu_adjusted_value,
        adjusted_gap, verdict, evaluation_mode, protection_tier,
        required_target, fair_maximum, trade_intelligence, suggested_correction,
        league_id, submitting_team_id, other_team_id, review_status,
        submitter_name, submitter_note, current_revision, posture, shadow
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
             else p_shadow || jsonb_build_object('revision', 0, 'stored_at', now()) end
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

    return query select v_trade.id, v_trade.trade_number, v_trade.accepted_at;
end;
$$;

-- ============================================================
-- 5. Commissioner: Shadow list, calls, recompute
-- ============================================================

-- Every non-reversed league trade, with what the browser needs to compare
-- v4.4 with v5.0 and to recompute: both packages (current revision), posture,
-- the teams' control at submission time is in the posture; current control
-- here. The call is returned only while it is for the current revision.
create or replace function public.commissioner_shadow_list(p_league_id uuid)
returns table (
    trade_id uuid,
    trade_number bigint,
    accepted_at timestamptz,
    review_status text,
    current_revision integer,
    submitting_team text,
    submitting_control text,
    other_team text,
    other_control text,
    user_team_assets jsonb,
    cpu_team_assets jsonb,
    user_adjusted_value double precision,
    cpu_adjusted_value double precision,
    verdict text,
    evaluation_mode text,
    posture jsonb,
    shadow jsonb,
    call text,
    call_note text,
    called_by text,
    called_at timestamptz,
    stale_call text
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
    select tr.id, tr.trade_number, tr.accepted_at, tr.review_status, tr.current_revision,
           st.abbreviation, st.controlled_by, ot.abbreviation, ot.controlled_by,
           tr.user_team_assets, tr.cpu_team_assets, tr.user_adjusted_value, tr.cpu_adjusted_value,
           tr.verdict, tr.evaluation_mode, tr.posture, tr.shadow,
           case when c.revision = tr.current_revision then c.call end,
           case when c.revision = tr.current_revision then c.note end,
           case when c.revision = tr.current_revision then c.called_by end,
           case when c.revision = tr.current_revision then c.called_at end,
           case when c.revision <> tr.current_revision then c.call end
    from trades tr
    join leagues l on l.id = tr.league_id and l.status = 'ACTIVE'
    left join league_teams st on st.id = tr.submitting_team_id
    left join league_teams ot on ot.id = tr.other_team_id
    left join shadow_calls c on c.trade_id = tr.id
    where tr.league_id = p_league_id
      and tr.deleted_at is null
      and tr.review_status <> 'REVERSED'
    order by tr.trade_number desc;
$$;

create or replace function public.commissioner_shadow_call(
    p_league_id uuid, p_trade_id uuid, p_revision integer, p_call text, p_note text, p_commissioner_name text
)
returns table (call text, revision integer)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_trade trades%rowtype;
    v_name text := trim(coalesce(p_commissioner_name, ''));
    v_note text := nullif(trim(coalesce(p_note, '')), '');
    v_call text := nullif(upper(trim(coalesce(p_call, ''))), '');
begin
    if length(v_name) not between 1 and 60 then
        raise exception using errcode = '22023', message = 'Commissioner name must be 1 to 60 characters.';
    end if;
    if v_note is not null and length(v_note) > 300 then
        raise exception using errcode = '22023', message = 'The note must be 300 characters or fewer.';
    end if;
    if v_call is not null and v_call not in ('V44_RIGHT', 'V5_RIGHT', 'NEITHER') then
        raise exception using errcode = '22023', message = 'Unknown call.';
    end if;

    select * into v_trade from trades t
    where t.id = p_trade_id and t.league_id = p_league_id and t.deleted_at is null
    for update;
    if not found then
        raise exception using errcode = 'P0002', message = 'Trade not found in this league.';
    end if;
    if v_trade.current_revision is distinct from p_revision then
        raise exception using errcode = '22023', message = 'This trade has changed. Reload the Shadow list.';
    end if;
    if v_trade.shadow is null or (v_trade.shadow ->> 'revision')::integer is distinct from v_trade.current_revision then
        raise exception using errcode = '22023', message = 'Recompute this trade before making a call.';
    end if;

    if v_call is null then
        delete from shadow_calls s where s.trade_id = p_trade_id;
    else
        insert into shadow_calls (trade_id, revision, call, note, called_by)
        values (p_trade_id, p_revision, v_call, v_note, v_name)
        on conflict (trade_id) do update
        set revision = excluded.revision, call = excluded.call, note = excluded.note,
            called_by = excluded.called_by, called_at = now();
    end if;

    insert into audit_events (trade_id, trade_number, action, administrator_name, reason, league_id, actor_role, details)
    values (v_trade.id, v_trade.trade_number, 'SHADOW_CALL', v_name, v_note, p_league_id, 'COMMISSIONER',
            jsonb_build_object('call', v_call, 'revision', p_revision,
                               'v44', v_trade.verdict, 'v5', v_trade.shadow ->> 'verdict'));

    return query select v_call, p_revision;
end;
$$;

-- Stores a recomputed shadow result for the trade's current revision. A call
-- made for an earlier revision stops counting (it stays in shadow_calls until
-- replaced, and in the audit log).
create or replace function public.commissioner_shadow_recompute(
    p_league_id uuid, p_trade_id uuid, p_revision integer, p_shadow jsonb, p_commissioner_name text
)
returns table (revision integer, verdict text)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_trade trades%rowtype;
    v_name text := trim(coalesce(p_commissioner_name, ''));
begin
    if length(v_name) not between 1 and 60 then
        raise exception using errcode = '22023', message = 'Commissioner name must be 1 to 60 characters.';
    end if;
    if p_shadow is null or jsonb_typeof(p_shadow) <> 'object' or length(p_shadow::text) > 8000 then
        raise exception using errcode = '22023', message = 'The shadow result is invalid.';
    end if;

    select * into v_trade from trades t
    where t.id = p_trade_id and t.league_id = p_league_id and t.deleted_at is null
    for update;
    if not found then
        raise exception using errcode = 'P0002', message = 'Trade not found in this league.';
    end if;
    if v_trade.current_revision is distinct from p_revision then
        raise exception using errcode = '22023', message = 'This trade has changed. Reload the Shadow list.';
    end if;

    update trades set shadow = p_shadow || jsonb_build_object('revision', p_revision, 'stored_at', now())
    where id = p_trade_id;

    insert into audit_events (trade_id, trade_number, action, administrator_name, reason, league_id, actor_role, details)
    values (v_trade.id, v_trade.trade_number, 'SHADOW_RECOMPUTED', v_name, null, p_league_id, 'COMMISSIONER',
            jsonb_build_object('revision', p_revision,
                               'before', case when v_trade.shadow is null then null else jsonb_build_object(
                                   'revision', v_trade.shadow -> 'revision', 'verdict', v_trade.shadow -> 'verdict',
                                   'distance', v_trade.shadow -> 'distance', 'engine', v_trade.shadow -> 'engine') end,
                               'after', jsonb_build_object('verdict', p_shadow -> 'verdict', 'distance', p_shadow -> 'distance',
                                                           'engine', p_shadow -> 'engine')));

    return query select p_revision, p_shadow ->> 'verdict';
end;
$$;

-- ============================================================
-- 6. Grants
-- ============================================================

alter table public.shadow_calls enable row level security;
revoke all on table public.shadow_calls from anon, authenticated;
grant select, insert, update, delete on table public.shadow_calls to service_role;

alter table public.contract_curves enable row level security;
revoke all on table public.contract_curves from anon, authenticated;
grant select, insert, update, delete on table public.contract_curves to service_role;

revoke all on function public.league_contract_curve(text) from public, anon, authenticated;
grant execute on function public.league_contract_curve(text) to anon, authenticated, service_role;

do $$
declare
    f text;
begin
    foreach f in array array[
        'public.submit_league_trade(uuid, uuid, uuid, text, text, jsonb, jsonb, jsonb)',
        'public.commissioner_shadow_list(uuid)',
        'public.commissioner_shadow_call(uuid, uuid, integer, text, text, text)',
        'public.commissioner_shadow_recompute(uuid, uuid, integer, jsonb, text)'
    ] loop
        execute format('revoke all on function %s from public, anon, authenticated', f);
        execute format('grant execute on function %s to service_role', f);
    end loop;

    -- Internal and owner SQL only (Supabase SQL editor).
    foreach f in array array[
        'public.contract_curve_fit(uuid, jsonb, text[])',
        'public.refit_contract_curve(uuid, uuid, text, text)',
        'public.maybe_refit_contract_curve(uuid)',
        'public.owner_contract_curve_check(text, integer, integer, text[])',
        'public.owner_refit_contract_curve(text, integer, integer)'
    ] loop
        execute format('revoke all on function %s from public, anon, authenticated, service_role', f);
    end loop;
end;
$$;
