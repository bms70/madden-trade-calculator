-- Madden League Trade Calculator
-- Fix on Web Release v5.2: the contract curve refit matches the first curve.
-- Rulesets, valuation, stored trades and the current curve are unchanged.
--
-- The curve in use (season 2027, week 9) was fitted from roster and injured
-- reserve players, with the sample standard deviation as each group's spread. The refit that runs after Draft complete left injured
-- reserve out and used the population standard deviation, so next season's
-- curve would have been made a different way from this one.
--
-- * contract_curve_fit, fit_contract_curve_shape, owner_contract_curve_check:
--   ROSTER and IR players by default (they were ROSTER only). Practice squad
--   and free agents stay out. A different list can still be passed.
-- * contract_curve_fit: spread = the sample standard deviation, never under
--   0.3 as before. A group of one player has no deviation, so it gets 0.3.
--
-- Nothing refits when this is applied. It counts from the next refit: the
-- automatic one after Draft complete, or Owner mode's Refit and Compare.
-- Everything else in the three functions is unchanged, and so are their grants.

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
        from player_history h cross join s
        where h.snapshot_id = p_snapshot_id
          and player_status(h.team_id, h.is_free_agent, h.is_on_ir, h.is_on_practice_squad) = any (p_statuses)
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
        from player_history h
        where h.snapshot_id = p_snapshot_id
          and player_status(h.team_id, h.is_free_agent, h.is_on_ir, h.is_on_practice_squad) = any (p_statuses)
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

create or replace function public.owner_contract_curve_check(
    p_name text, p_season integer, p_week integer, p_statuses text[] default array['ROSTER', 'IR']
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
