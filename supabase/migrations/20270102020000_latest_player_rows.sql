-- An export that's sent more than once keeps a row per player per send. Several
-- readers took all of them, so a player cut between two sends was still listed on
-- his old team (player picker, captains, trade matching), League activity missed
-- the cut, and counts were too high. Everything now reads each player's newest row.
-- Nothing is deleted, and an export sent once gives the same results as before.
-- No ruleset change. Safe to run again.

create or replace function public.snapshot_players(p_snapshot_id uuid)
returns setof public.player_history
language sql
stable
as $$
    select distinct on (h.roster_id) h.*
    from public.player_history h
    where h.snapshot_id = p_snapshot_id
    order by h.roster_id, h.received_at desc;
$$;
revoke all on function public.snapshot_players(uuid) from public, anon, authenticated;

create or replace function public.league_roster_players(p_name text, p_team_id uuid)
returns table (
    roster_id bigint,
    full_name text,
    madden_position text,
    calc_position text,
    ovr integer,
    age integer,
    dev text,
    cap_hit_m numeric,
    years_left integer,
    years_pro integer,
    injury_rating integer,
    roster_status text,
    snapshot_id uuid,
    season integer,
    week integer
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
    with lg as (
        select l.id, l.current_snapshot_id from leagues l
        where l.status = 'ACTIVE' and l.name_key = league_name_key(p_name)
    ),
    snap as (
        select s.id, s.season, s.week
        from lg join import_snapshots s on s.id = coalesce(lg.current_snapshot_id, (
            select x.id from import_snapshots x
            where x.league_id = lg.id and x.status <> 'REJECTED'
              and exists (select 1 from player_history h where h.snapshot_id = x.id and h.team_id is not null)
            order by x.first_received_at desc limit 1))
    )
    select distinct on (h.roster_id)
           h.roster_id,
           trim(coalesce(h.first_name, '') || ' ' || coalesce(h.last_name, '')),
           h.position,
           v5_position(h.position),
           h.ovr, h.age,
           case h.dev_trait when 0 then 'Normal' when 1 then 'Star' when 2 then 'Superstar' when 3 then 'X-Factor' end,
           round(h.cap_hit / 100.0, 2),
           nullif(h.contract_years_left, 0),
           h.years_pro,
           h.injury_rating,
           player_status(h.team_id, h.is_free_agent, h.is_on_ir, h.is_on_practice_squad),
           snap.id, snap.season, snap.week
    from snap
    join lg on true
    join player_history h on h.snapshot_id = snap.id
    where league_team_of(lg.id, h.team_id) = p_team_id
      and not exists (select 1 from player_history newer  -- his newest row in this export
                      where newer.league_id = h.league_id and newer.roster_id = h.roster_id
                        and newer.snapshot_id = h.snapshot_id and newer.received_at > h.received_at)
      and player_status(h.team_id, h.is_free_agent, h.is_on_ir, h.is_on_practice_squad) in ('ROSTER', 'IR', 'PRACTICE SQUAD')
    order by h.roster_id, h.received_at desc;
$$;

create or replace function public.commissioner_player_candidates(p_league_id uuid, p_trade_id uuid)
returns table (roster_id bigint, player text, pos text, ovr integer, age integer, team text)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
    with t as (
        select tr.id, tr.submitting_team_id, tr.other_team_id,
               ledger_trade_snapshot(tr.league_id, tr.accepted_at) as snapshot_id
        from trades tr
        where tr.id = p_trade_id and tr.league_id = p_league_id and tr.deleted_at is null
    )
    select distinct on (h.roster_id)
           h.roster_id, trim(coalesce(h.first_name, '') || ' ' || coalesce(h.last_name, '')),
           v44_position(h.position), h.ovr, h.age, lt.abbreviation
    from t
    join player_history h on h.snapshot_id = t.snapshot_id
    join league_teams lt on lt.id = league_team_of(h.league_id, h.team_id)
    where lt.id in (t.submitting_team_id, t.other_team_id)
      and not exists (select 1 from player_history newer  -- his newest row in this export
                      where newer.league_id = h.league_id and newer.roster_id = h.roster_id
                        and newer.snapshot_id = h.snapshot_id and newer.received_at > h.received_at)
    order by h.roster_id, h.received_at desc;
$$;

create or replace function public.ledger_match_on_team(
    p_snapshot_id uuid, p_league_team_id uuid,
    p_name text, p_pos text, p_ovr integer, p_age integer
)
returns table (roster_id bigint, match_status text, match_method text)
language plpgsql
set search_path = public, pg_temp
as $$
declare
    v_key text := ledger_name_key(p_name);
    v_ids bigint[];
begin
    create temp table if not exists ledger_roster (
        roster_id bigint, full_key text, last_key text, first_initial text,
        v44_position text, ovr integer, age integer
    ) on commit drop;
    truncate ledger_roster;

    insert into ledger_roster
    select distinct on (h.roster_id)
        h.roster_id,
        ledger_name_key(coalesce(h.first_name, '') || ' ' || coalesce(h.last_name, '')),
        ledger_name_key(h.last_name),
        left(ledger_name_key(h.first_name), 1),
        v44_position(h.position), h.ovr, h.age
    from player_history h
    where h.snapshot_id = p_snapshot_id and league_team_of(h.league_id, h.team_id) = p_league_team_id
      and not exists (select 1 from player_history newer  -- his newest row in this export
                      where newer.league_id = h.league_id and newer.roster_id = h.roster_id
                        and newer.snapshot_id = h.snapshot_id and newer.received_at > h.received_at)
    order by h.roster_id, h.received_at desc;

    if v_key is not null then
        -- Exact full name
        select array_agg(r.roster_id) into v_ids from ledger_roster r where r.full_key = v_key;
        if cardinality(v_ids) > 1 and p_pos is not null then
            select array_agg(r.roster_id) into v_ids
            from ledger_roster r where r.full_key = v_key and r.v44_position = p_pos;
        end if;
        if cardinality(v_ids) = 1 then
            return query select v_ids[1], 'EXACT'::text, 'FULL_NAME'::text; return;
        elsif cardinality(v_ids) > 1 then
            return query select null::bigint, 'AMBIGUOUS'::text, 'FULL_NAME'::text; return;
        end if;

        -- Close: last name, initial + last name, or a small typo
        select array_agg(r.roster_id) into v_ids
        from ledger_roster r
        where r.last_key = v_key
           or r.first_initial || r.last_key = v_key
           or (length(v_key) >= 5 and ledger_levenshtein(r.full_key, v_key) <= 2);
        if cardinality(v_ids) > 1 and p_pos is not null then
            select array_agg(x) into v_ids
            from unnest(v_ids) x
            where exists (select 1 from ledger_roster r where r.roster_id = x and r.v44_position = p_pos);
        end if;
        if cardinality(v_ids) = 1 then
            return query select v_ids[1], 'CLOSE'::text, 'NAME_CLOSE'::text; return;
        elsif cardinality(v_ids) > 1 then
            return query select null::bigint, 'AMBIGUOUS'::text, 'NAME_CLOSE'::text; return;
        end if;
        return;
    end if;

    -- No name typed: position + OVR (+ age when given)
    if p_pos is not null and p_ovr is not null then
        select array_agg(r.roster_id) into v_ids
        from ledger_roster r
        where r.v44_position = p_pos and r.ovr = p_ovr and (p_age is null or r.age = p_age);
        if cardinality(v_ids) = 1 then
            return query select v_ids[1], 'CLOSE'::text, 'POS_OVR_AGE'::text; return;
        elsif cardinality(v_ids) > 1 then
            return query select null::bigint, 'AMBIGUOUS'::text, 'POS_OVR_AGE'::text; return;
        end if;
    end if;
end;
$$;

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
        from snapshot_players(league_export_in_use(p_league_id)) h
        where h.roster_id = p_roster_id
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

create or replace function public.commissioner_snapshots(p_league_id uuid, p_limit integer default 10)
returns table (
    snapshot_id uuid,
    first_received_at timestamptz,
    status text,
    season integer,
    stage_index integer,
    week integer,
    rosters_received integer,
    teams_in_league integer,
    missing_roster_count integer,
    complete boolean,
    players integer,
    free_agents integer,
    history_failed integer,
    is_current boolean
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
    select s.id, s.first_received_at, s.status, s.season, s.stage_index, s.week,
           (s.diagnostics ->> 'rosters_received')::integer,
           (s.diagnostics ->> 'teams_in_league')::integer,
           coalesce(jsonb_array_length(case when jsonb_typeof(s.diagnostics -> 'missing_roster_team_ids') = 'array'
                                            then s.diagnostics -> 'missing_roster_team_ids' end), 0),
           coalesce((s.diagnostics ->> 'complete')::boolean, false),
           n.players,
           n.free_agents,
           (select count(*)::integer from import_payloads p where p.snapshot_id = s.id and p.history_status = 'FAILED'),
           coalesce(s.id = l.current_snapshot_id, false)
    from import_snapshots s
    join leagues l on l.id = s.league_id and l.status = 'ACTIVE'
    cross join lateral (
        select count(h.team_id)::integer as players, (count(*) - count(h.team_id))::integer as free_agents
        from snapshot_players(s.id) h
    ) n
    where s.league_id = p_league_id
    order by s.first_received_at desc
    limit greatest(1, least(coalesce(p_limit, 10), 50));
$$;

create or replace function public.contract_curve_fit(
    p_snapshot_id uuid, p_shape jsonb, p_statuses text[] default array['ROSTER', 'IR']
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
        from snapshot_players(p_snapshot_id) h cross join s
        where player_status(h.team_id, h.is_free_agent, h.is_on_ir, h.is_on_practice_squad) = any (p_statuses)
          and h.cap_hit > 0 and h.ovr is not null and v5_position(h.position) is not null
    ),
    g as (
        select pos, grp, count(*)::integer as n, avg(r) as offset_,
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
                    'spread', round(greatest(0.3, coalesce(g.sd_samp, 0))::numeric, 4),
                    'n', g.n,
                    'sd_sample', round(coalesce(g.sd_samp, 0)::numeric, 4))) from g), '{}'::jsonb))
    from info;
$$;

create or replace function public.fit_contract_curve_shape(
    p_snapshot_id uuid, p_start jsonb, p_statuses text[] default array['ROSTER', 'IR']
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_d double precision := (p_start ->> 'U')::double precision - (p_start ->> 'L')::double precision;
    v_k double precision := (p_start ->> 'k')::double precision;
    v_m double precision := (p_start ->> 'm')::double precision;
    v_lambda double precision := 0.001;
    v_sse double precision;
    v_new_sse double precision;
    a11 double precision; a12 double precision; a13 double precision;
    a22 double precision; a23 double precision; a33 double precision;
    b1 double precision; b2 double precision; b3 double precision;
    m11 double precision; m22 double precision; m33 double precision;
    v_det double precision;
    d1 double precision; d2 double precision; d3 double precision;
    v_n integer;
    v_l double precision;
    v_iterations integer := 0;
begin
    if v_d is null or v_k is null or v_m is null then
        raise exception using errcode = '22023', message = 'A starting shape (L, U, k, m) is required.';
    end if;

    drop table if exists pg_temp.curve_fit_players;
    create temp table curve_fit_players on commit drop as
        select v5_position(h.position) || '|' || case when h.years_pro = 0 then 'rookie' else 'veteran' end as g,
               h.ovr::double precision as ovr,
               ln(h.cap_hit / 100.0) as y
        from snapshot_players(p_snapshot_id) h
        where player_status(h.team_id, h.is_free_agent, h.is_on_ir, h.is_on_practice_squad) = any (p_statuses)
          and h.cap_hit > 0 and h.ovr is not null and v5_position(h.position) is not null;

    select count(*) into v_n from curve_fit_players;
    if v_n < 500 then
        raise exception using errcode = '22023', message = 'That export has too few players to fit a curve.';
    end if;

    for i in 1 .. 200 loop
        -- Residuals and the group-centred Jacobian at (D, k, m).
        with b as (
            select g, ovr, y, 1 / (1 + exp(-v_k * (ovr - v_m))) as s from curve_fit_players
        ),
        c as (
            select g, y - v_d * s as z, s as j1,
                   v_d * s * (1 - s) * (ovr - v_m) as j2,
                   -v_d * s * (1 - s) * v_k as j3
            from b
        ),
        gm as (
            select g, avg(z) as zm, avg(j1) as m1, avg(j2) as m2, avg(j3) as m3 from c group by g
        ),
        r as (
            select c.z - gm.zm as r, c.j1 - gm.m1 as x1, c.j2 - gm.m2 as x2, c.j3 - gm.m3 as x3
            from c join gm using (g)
        )
        select sum(r.r * r.r), sum(x1 * x1), sum(x1 * x2), sum(x1 * x3), sum(x2 * x2), sum(x2 * x3), sum(x3 * x3),
               sum(x1 * r.r), sum(x2 * r.r), sum(x3 * r.r)
        into v_sse, a11, a12, a13, a22, a23, a33, b1, b2, b3
        from r;

        -- Damped normal equations, solved by Cramer's rule; retry with more
        -- damping until the step lowers the squared error.
        loop
            m11 := a11 * (1 + v_lambda); m22 := a22 * (1 + v_lambda); m33 := a33 * (1 + v_lambda);
            v_det := m11 * (m22 * m33 - a23 * a23) - a12 * (a12 * m33 - a23 * a13) + a13 * (a12 * a23 - m22 * a13);
            exit when v_lambda > 1e12;
            if abs(v_det) > 1e-300 then
                d1 := (b1 * (m22 * m33 - a23 * a23) - a12 * (b2 * m33 - a23 * b3) + a13 * (b2 * a23 - m22 * b3)) / v_det;
                d2 := (m11 * (b2 * m33 - a23 * b3) - b1 * (a12 * m33 - a23 * a13) + a13 * (a12 * b3 - b2 * a13)) / v_det;
                d3 := (m11 * (m22 * b3 - b2 * a23) - a12 * (a12 * b3 - b2 * a13) + b1 * (a12 * a23 - m22 * a13)) / v_det;
                if v_d + d1 > 0 and v_k + d2 between 0.01 and 2 then
                    with b as (
                        select g, y - (v_d + d1) / (1 + exp(-(v_k + d2) * (ovr - (v_m + d3)))) as z from curve_fit_players
                    ),
                    gm as (select g, avg(z) as zm from b group by g)
                    select sum((b.z - gm.zm) * (b.z - gm.zm)) into v_new_sse from b join gm using (g);
                    if v_new_sse < v_sse then
                        v_d := v_d + d1; v_k := v_k + d2; v_m := v_m + d3;
                        v_lambda := greatest(v_lambda / 10, 1e-9);
                        exit;
                    end if;
                end if;
            end if;
            v_lambda := v_lambda * 10;
        end loop;

        v_iterations := i;
        exit when v_lambda > 1e12
               or (v_new_sse is not null and abs(v_sse - v_new_sse) <= 1e-12 * greatest(v_sse, 1e-12));
    end loop;

    if v_m not between 60 and 99 or v_k not between 0.02 and 1 then
        raise exception using errcode = '22023',
            message = format('The shape fit did not settle (k %s, m %s). Refit with the shape held instead.',
                             round(v_k::numeric, 4), round(v_m::numeric, 2));
    end if;

    select avg(y - v_d / (1 + exp(-v_k * (ovr - v_m)))) into v_l from curve_fit_players;

    return jsonb_build_object(
        'L', round(v_l::numeric, 5),
        'U', round((v_l + v_d)::numeric, 5),
        'k', round(v_k::numeric, 5),
        'm', round(v_m::numeric, 5),
        'fit', jsonb_build_object('players', v_n, 'iterations', v_iterations,
                                  'rms', round(sqrt(v_sse / v_n)::numeric, 4))
    );
end;
$$;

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
        from snapshot_players(x.id) h
        where h.rookie_year = l.current_draft_year
          and h.team_id is not null
          and not coalesce(h.is_free_agent, false)
    ) r
    where l.id = p_league_id
      and l.status = 'ACTIVE'
      and l.auto_draft_rollover
      and l.current_draft_year is not null
      and x.status <> 'REJECTED'
      and (x.status <> 'RECEIVING' or x.last_received_at < now() - interval '10 minutes')
      and coalesce((x.diagnostics ->> 'complete')::boolean, false)
      and x.season is not null and x.season >= l.current_draft_year
      and r.n >= 100
    order by x.first_received_at desc
    limit 1;
$$;

create or replace view public.roster_moves
with (security_invoker = true)
as
with snaps as (
    select s.id, s.league_id, s.first_received_at, s.season, s.stage_index, s.week,
           lag(s.id) over w as prev_id,
           lag(s.first_received_at) over w as prev_received_at,
           lag(s.season) over w as prev_season,
           lag(s.week) over w as prev_week
    from import_snapshots s
    where s.season is not null
      and exists (select 1 from player_history h where h.snapshot_id = s.id)
    window w as (partition by s.league_id order by s.first_received_at)
),
players as (
    select distinct on (h.snapshot_id, h.roster_id)
        h.snapshot_id, h.roster_id, h.team_id, h.first_name, h.last_name, h.position, h.ovr,
        player_status(h.team_id, h.is_free_agent, h.is_on_ir, h.is_on_practice_squad) as roster_status,
        h.contract_length, h.contract_salary, h.contract_years_left
    from player_history h
    -- An export sent more than once: each player's newest row.
    order by h.snapshot_id, h.roster_id, h.received_at desc
),
moves as (
    select
        sn.league_id, sn.prev_id as from_snapshot_id, sn.id as to_snapshot_id,
        sn.prev_received_at, sn.first_received_at as received_at,
        sn.prev_season, sn.prev_week, sn.season, sn.stage_index, sn.week,
        b.roster_id,
        trim(coalesce(b.first_name, '') || ' ' || coalesce(b.last_name, '')) as player,
        v44_position(b.position) as position,
        b.ovr,
        league_team_of(sn.league_id, a.team_id) as from_team_id,
        league_team_of(sn.league_id, b.team_id) as to_team_id,
        a.roster_status as from_status,
        b.roster_status as to_status,
        case when a.team_id is null or b.team_id is null then null
             -- Bonus and cap hit change with every trade (the bonus stays with the
             -- old team), so only salary, length and years left signal a new contract.
             else (a.contract_length, a.contract_salary, a.contract_years_left)
                  is distinct from (b.contract_length, b.contract_salary, b.contract_years_left) end as contract_changed
    from snaps sn
    join players a on a.snapshot_id = sn.prev_id
    join players b on b.snapshot_id = sn.id and b.roster_id = a.roster_id
    where sn.prev_id is not null
      -- Same league team under a new Madden ID is not a move.
      and coalesce(league_team_of(sn.league_id, a.team_id)::text, 'madden:' || a.team_id)
          is distinct from coalesce(league_team_of(sn.league_id, b.team_id)::text, 'madden:' || b.team_id)
)
select
    m.league_id,
    m.prev_season as from_season,
    m.prev_week as from_week,
    m.season as to_season,
    m.week as to_week,
    m.received_at,
    m.roster_id,
    m.player,
    m.position,
    m.ovr,
    ft.abbreviation as from_team,
    tt.abbreviation as to_team,
    (select min(l.trade_number) from trade_ledger l
      where l.league_id = m.league_id and l.roster_id = m.roster_id
        and l.from_team_id = ft.id and l.to_team_id = tt.id
        and l.accepted_at <= m.received_at + interval '7 days'
        and l.accepted_at >= m.prev_received_at - interval '30 days') as logged_trade_number,
    case when m.from_status = 'FREE AGENT' then 'SIGNING'
         when m.to_status = 'FREE AGENT' then 'RELEASE'
         when exists (
        select 1 from trade_ledger l
        where l.league_id = m.league_id and l.roster_id = m.roster_id
          and l.from_team_id = ft.id and l.to_team_id = tt.id
          and l.accepted_at <= m.received_at + interval '7 days'
          and l.accepted_at >= m.prev_received_at - interval '30 days')
         then 'LOGGED'
         -- Signed off another team's practice squad, or cut and signed to one.
         when 'PRACTICE SQUAD' in (m.from_status, m.to_status) then 'PRACTICE SQUAD'
         else 'NOT LOGGED' end as status,
    m.from_snapshot_id,
    m.to_snapshot_id,
    m.from_status,
    m.to_status,
    m.contract_changed,
    m.from_team_id,
    m.to_team_id
from moves m
left join league_teams ft on ft.id = m.from_team_id
left join league_teams tt on tt.id = m.to_team_id;
