-- Madden League Trade Calculator
-- Web Release v5.0 (Phase 9), session 4: Owner mode, part 2, and feedback
--
-- * owner_web_action: every other Owner mode action, behind the owner session
--   (owner_session_require). It reuses the SQL owner commands, so the website
--   and the SQL Editor do the same thing:
--     new league setup  - CREATE_LEAGUE, SET_PASSWORD, LOAD_TEAMS, SETUP_PICKS
--     running leagues   - RENAME, SET_STATUS, ROTATE_SECRET
--     repairs           - REPLAY_PICKS, BUILD_IMPORT_HISTORY, MOVE_PRE_LEAGUE, IMPORT_HISTORY
--     contract curve    - CURVES, CURVE_CHECK, REFIT_CURVE (shape held or refit too)
--     oversight         - AUDIT (every league, filterable)
--     feedback          - FEEDBACK_LIST, FEEDBACK_SET, FEEDBACK_ENABLE
--   Risky actions (archive, rotate the secret, the repairs) need the league
--   name typed to confirm.
-- * Contract curve shape refit: fit_contract_curve_shape fits the S-curve's
--   shape to one export (Levenberg-Marquardt, group offsets profiled out);
--   refit_contract_curve takes an optional shape.
-- * Feedback: a short form on the calculator, stored for the owner only.
--   Ships switched off (site_settings.feedback_enabled = false); the button
--   shows "Coming soon" until the owner turns it on.
-- * Every league gets the seed contract curve when it's created (and any
--   league without one gets it now).

-- ============================================================
-- 0. Every league has a contract curve
-- ============================================================
-- The v4.5 migration seeded the 2027 week 9 fit for the leagues that existed
-- then. A league created later (Owner mode setup) gets the same seed, so the
-- refits and the members' page always have a current curve to start from.

create or replace function public.contract_curve_seed()
returns jsonb
language sql
immutable
set search_path = public, pg_temp
as $fn$
    select $seed${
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
}$seed$::jsonb;
$fn$;

create or replace function public.leagues_seed_contract_curve()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
    if not exists (select 1 from contract_curves c where c.league_id = new.id) then
        insert into contract_curves (league_id, season, week, method, players, curve, fitted_by)
        values (new.id, 2027, 9, 'SEED', 1698, contract_curve_seed(), 'Seed (Phase 7 fit)');
    end if;
    return new;
end;
$$;

create trigger leagues_seed_contract_curve
    after insert on public.leagues
    for each row execute function public.leagues_seed_contract_curve();

insert into contract_curves (league_id, season, week, method, players, curve, fitted_by)
select l.id, 2027, 9, 'SEED', 1698, contract_curve_seed(), 'Seed (Phase 7 fit)'
from leagues l
where not exists (select 1 from contract_curves c where c.league_id = l.id);

revoke all on function public.contract_curve_seed() from public, anon, authenticated;
revoke all on function public.leagues_seed_contract_curve() from public, anon, authenticated;

-- ============================================================
-- 1. Contract curve: fit the shape too
-- ============================================================

-- Fits L, U, k, m to one export. Group offsets are profiled out (each group's
-- mean residual), so only the S-curve's height D = U - L, k and m are fitted;
-- L is then set so the player-weighted offsets average zero. Starts from
-- p_start (normally the current shape).
create or replace function public.fit_contract_curve_shape(
    p_snapshot_id uuid, p_start jsonb, p_statuses text[] default array['ROSTER']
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

-- refit_contract_curve with an optional shape (null = keep the current one).
drop function public.refit_contract_curve(uuid, uuid, text, text);

create function public.refit_contract_curve(
    p_league_id uuid, p_snapshot_id uuid, p_method text, p_actor text, p_shape jsonb default null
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
    if p_shape is not null then
        v_shape := jsonb_build_object('L', p_shape -> 'L', 'U', p_shape -> 'U', 'k', p_shape -> 'k', 'm', p_shape -> 'm');
    end if;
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
    if p_shape is not null then
        v_curve := v_curve || jsonb_build_object(
            'description', 'Ruleset v5.0 contract curve, refit from one export with the S-curve shape fitted too (fit_contract_curve_shape).',
            'shape_fit', p_shape -> 'fit');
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
                               'week', v_snap.week, 'players', (v_curve #>> '{fitted_from,players}')::integer,
                               'shape_fitted', p_shape is not null));
    return v_id;
end;
$$;

-- ============================================================
-- 2. Feedback (built, switched off)
-- ============================================================

create table public.site_settings (
    key text primary key,
    value jsonb not null,
    updated_at timestamptz not null default now()
);

insert into public.site_settings (key, value) values ('feedback_enabled', 'false'::jsonb);

create table public.feedback (
    id uuid primary key default gen_random_uuid(),
    created_at timestamptz not null default now(),
    league_id uuid references public.leagues(id),
    kind text not null check (kind in ('BUG', 'IDEA', 'OTHER')),
    message text not null check (length(message) between 1 and 1000),
    name text check (name is null or length(name) between 1 and 60),
    page_version text check (page_version is null or length(page_version) <= 40),
    trade jsonb check (trade is null or (jsonb_typeof(trade) = 'object' and length(trade::text) <= 20000)),
    client_sha256 text not null check (client_sha256 ~ '^[0-9a-f]{64}$'),
    status text not null default 'NEW' check (status in ('NEW', 'SEEN', 'DONE')),
    owner_note text check (owner_note is null or length(owner_note) <= 500),
    updated_at timestamptz not null default now()
);

create index feedback_created_idx on public.feedback (created_at desc);
create index feedback_client_idx on public.feedback (client_sha256, created_at desc);

alter table public.site_settings enable row level security;
alter table public.feedback enable row level security;
revoke all on table public.site_settings from public, anon, authenticated;
revoke all on table public.feedback from public, anon, authenticated;

-- For the calculator: is the Feedback button on?
create or replace function public.site_flags()
returns table (feedback_enabled boolean)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
    select coalesce((select (value)::text = 'true' from site_settings where key = 'feedback_enabled'), false);
$$;

-- From the calculator. p_client is a random per-browser ID (hashed here), so
-- one browser can send at most 5 a day; the whole site at most 200 a day.
create or replace function public.submit_feedback(
    p_kind text,
    p_message text,
    p_name text,
    p_league_name text,
    p_page_version text,
    p_trade jsonb,
    p_client text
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

    insert into feedback (league_id, kind, message, name, page_version, trade, client_sha256)
    values (v_league, v_kind, v_message, v_name, left(p_page_version, 40), p_trade, v_client);
    return query select 'OK'::text;
end;
$$;

-- ============================================================
-- 3. Owner actions from the website
-- ============================================================

create or replace function public.owner_web_action(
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
    v_snapshot uuid;
    v_shape jsonb;
    v_id uuid;
    v_result jsonb;
begin
    perform owner_session_require(p_token_sha256);

    -- Actions that don't need a league
    if v_action = 'CREATE_LEAGUE' then
        select jsonb_agg(to_jsonb(r)) into v_result
        from owner_create_league(v_args ->> 'name', coalesce(v_args ->> 'madden_version', 'Madden 27')) r;
        return v_result -> 0 || jsonb_build_object(
            'league_id', (select l.id from leagues l where l.name_key = league_name_key(v_args ->> 'name')));
    elsif v_action = 'AUDIT' then
        return coalesce((
            select jsonb_agg(to_jsonb(x) order by x.occurred_at desc)
            from (
                select a.occurred_at, l.name as league_name, a.action, a.actor_role,
                       a.administrator_name, a.trade_number, a.reason, a.details
                from audit_events a
                left join leagues l on l.id = a.league_id
                left join trades t on t.id = a.trade_id
                where (p_league_id is null or coalesce(a.league_id, t.league_id) = p_league_id)
                  and (nullif(v_args ->> 'action', '') is null or a.action = upper(v_args ->> 'action'))
                  and (nullif(v_args ->> 'actor_role', '') is null or a.actor_role = upper(v_args ->> 'actor_role'))
                  and (nullif(v_args ->> 'before', '') is null or a.occurred_at < (v_args ->> 'before')::timestamptz)
                order by a.occurred_at desc
                limit least(greatest(coalesce((v_args ->> 'limit')::integer, 100), 1), 500)
            ) x), '[]'::jsonb);
    elsif v_action = 'FEEDBACK_LIST' then
        return coalesce((
            select jsonb_agg(to_jsonb(x) order by x.created_at desc)
            from (
                select f.id, f.created_at, l.name as league_name, f.kind, f.message, f.name,
                       f.page_version, f.trade, f.status, f.owner_note, f.updated_at
                from feedback f
                left join leagues l on l.id = f.league_id
                where (p_league_id is null or f.league_id = p_league_id)
                  and (nullif(v_args ->> 'kind', '') is null or f.kind = upper(v_args ->> 'kind'))
                  and (nullif(v_args ->> 'status', '') is null or f.status = upper(v_args ->> 'status'))
                order by f.created_at desc
                limit 300
            ) x), '[]'::jsonb);
    elsif v_action = 'FEEDBACK_SET' then
        if upper(coalesce(v_args ->> 'status', '')) not in ('NEW', 'SEEN', 'DONE') then
            raise exception using errcode = '22023', message = 'Status must be New, Seen or Done.';
        end if;
        if length(coalesce(v_args ->> 'note', '')) > 500 then
            raise exception using errcode = '22023', message = 'The note must be 500 characters or fewer.';
        end if;
        update feedback f
        set status = upper(v_args ->> 'status'),
            owner_note = nullif(trim(coalesce(v_args ->> 'note', '')), ''),
            updated_at = now()
        where f.id = (v_args ->> 'feedback_id')::uuid
        returning f.id into v_id;
        if v_id is null then
            raise exception using errcode = 'P0002', message = 'Feedback not found.';
        end if;
        return jsonb_build_object('id', v_id, 'status', upper(v_args ->> 'status'));
    elsif v_action = 'FEEDBACK_ENABLE' then
        if jsonb_typeof(v_args -> 'enabled') <> 'boolean' then
            raise exception using errcode = '22023', message = 'Say whether feedback is on.';
        end if;
        update site_settings set value = v_args -> 'enabled', updated_at = now() where key = 'feedback_enabled';
        return jsonb_build_object('feedback_enabled', (v_args ->> 'enabled')::boolean);
    elsif v_action = 'SETTINGS' then
        return jsonb_build_object('feedback_enabled', (select feedback_enabled from site_flags()),
                                  'feedback_new', (select count(*) from feedback f where f.status = 'NEW'));
    end if;

    -- Everything else is about one league
    select * into v_league from leagues l where l.id = p_league_id;
    if not found then
        raise exception using errcode = 'P0002', message = 'League not found.';
    end if;

    if v_action in ('SET_STATUS', 'ROTATE_SECRET', 'REPLAY_PICKS', 'BUILD_IMPORT_HISTORY', 'MOVE_PRE_LEAGUE')
       and (v_args ->> 'confirm_name' is null or league_name_key(v_args ->> 'confirm_name') <> v_league.name_key) then
        raise exception using errcode = '22023', message = 'Type the league name exactly to confirm.';
    end if;

    if v_action = 'RENAME' then
        select jsonb_agg(to_jsonb(r)) into v_result from owner_rename_league(v_league.name, v_args ->> 'new_name') r;
    elsif v_action = 'SET_STATUS' then
        select jsonb_agg(to_jsonb(r)) into v_result from owner_set_league_status(v_league.name, v_args ->> 'status') r;
    elsif v_action = 'SET_PASSWORD' then
        select jsonb_agg(to_jsonb(r)) into v_result from owner_set_commissioner_password(v_league.name, v_args ->> 'password') r;
    elsif v_action = 'ROTATE_SECRET' then
        select jsonb_agg(to_jsonb(r)) into v_result from owner_rotate_import_secret(v_league.name) r;
    elsif v_action = 'LOAD_TEAMS' then
        select jsonb_agg(to_jsonb(r)) into v_result from owner_load_teams(v_league.name) r;
    elsif v_action = 'SETUP_PICKS' then
        select jsonb_agg(to_jsonb(r)) into v_result
        from owner_setup_draft_picks(v_league.name, (v_args ->> 'draft_year')::integer) r;
    elsif v_action = 'REPLAY_PICKS' then
        select jsonb_agg(to_jsonb(r)) into v_result from owner_replay_pick_trades(v_league.name) r;
    elsif v_action = 'BUILD_IMPORT_HISTORY' then
        select jsonb_agg(to_jsonb(r)) into v_result from owner_build_import_history(v_league.name) r;
    elsif v_action = 'MOVE_PRE_LEAGUE' then
        select jsonb_agg(to_jsonb(r)) into v_result from owner_move_pre_league_history(v_league.name) r;
    elsif v_action = 'IMPORT_HISTORY' then
        select jsonb_agg(to_jsonb(r)) into v_result from owner_import_history(v_league.name) r;
    elsif v_action = 'CURVES' then
        select jsonb_agg(jsonb_build_object(
                   'id', c.id, 'method', c.method, 'season', c.season, 'week', c.week, 'players', c.players,
                   'fitted_at', c.fitted_at, 'fitted_by', c.fitted_by, 'is_current', c.is_current,
                   'curve', case when c.is_current then c.curve else null end)
                   order by c.fitted_at desc)
        into v_result from contract_curves c where c.league_id = v_league.id;
        -- Exports a curve can be fitted from (season, week, players)
        v_result := jsonb_build_object('curves', coalesce(v_result, '[]'::jsonb), 'exports', coalesce((
            select jsonb_agg(jsonb_build_object('season', e.season, 'week', e.week, 'received_at', e.first_received_at)
                             order by e.first_received_at desc)
            from (
                select distinct on (x.season, x.week) x.season, x.week, x.first_received_at
                from import_snapshots x
                where x.league_id = v_league.id and x.status <> 'REJECTED' and x.season is not null
                  and exists (select 1 from player_history h where h.snapshot_id = x.id)
                order by x.season, x.week, x.first_received_at desc
            ) e), '[]'::jsonb));
        return v_result;
    elsif v_action = 'CURVE_CHECK' then
        select jsonb_agg(to_jsonb(r)) into v_result
        from owner_contract_curve_check(v_league.name, (v_args ->> 'season')::integer, (v_args ->> 'week')::integer) r;
    elsif v_action = 'REFIT_CURVE' then
        select x.id into v_snapshot from import_snapshots x
        where x.league_id = v_league.id and x.season = (v_args ->> 'season')::integer
          and x.week = (v_args ->> 'week')::integer and x.status <> 'REJECTED'
          and exists (select 1 from player_history h where h.snapshot_id = x.id)
        order by x.first_received_at desc limit 1;
        if v_snapshot is null then
            raise exception using errcode = 'P0002', message = 'No export for that season and week.';
        end if;
        if coalesce((v_args ->> 'shape')::boolean, false) then
            select c.curve -> 'shape' into v_shape from contract_curves c where c.league_id = v_league.id and c.is_current;
            v_shape := fit_contract_curve_shape(v_snapshot,
                coalesce(v_shape, '{"L": -0.02317, "U": 3.46316, "k": 0.15105, "m": 82.85135}'::jsonb));
        end if;
        v_id := refit_contract_curve(v_league.id, v_snapshot, 'MANUAL', 'Site owner', v_shape);
        select jsonb_build_object('curve_id', c.id, 'season', c.season, 'week', c.week, 'players', c.players,
                                  'shape', c.curve -> 'shape', 'shape_fit', c.curve -> 'shape_fit')
        into v_result from contract_curves c where c.id = v_id;
        return v_result;
    else
        raise exception using errcode = '22023', message = 'Unknown owner action.';
    end if;

    return coalesce(v_result, '[]'::jsonb);
end;
$$;

-- ============================================================
-- 4. Grants
-- ============================================================

revoke all on function public.fit_contract_curve_shape(uuid, jsonb, text[]) from public, anon, authenticated, service_role;
revoke all on function public.refit_contract_curve(uuid, uuid, text, text, jsonb) from public, anon, authenticated, service_role;

revoke all on function public.site_flags() from public, anon, authenticated;
grant execute on function public.site_flags() to anon, authenticated, service_role;
revoke all on function public.submit_feedback(text, text, text, text, text, jsonb, text) from public, anon, authenticated;
grant execute on function public.submit_feedback(text, text, text, text, text, jsonb, text) to anon, authenticated, service_role;

revoke all on function public.owner_web_action(text, text, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.owner_web_action(text, text, uuid, jsonb) to service_role;
