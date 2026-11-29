-- Madden League Trade Calculator
-- Web Release v4.5 (Phase 8): League-mode player picker
-- Ruleset v4.4 and valuation.js remain official and unchanged.
--
-- * league_roster_players(name, team): a team's players in the league's
--   current export (the commissioner's choice, else the newest export with
--   rosters): active roster, IR and practice squad, with every calculator
--   field plus the injury rating (Ruleset v5.0 shadow). Members' read: the
--   same rosters Madden shows every owner.
-- * A picked player (asset.source.roster_id) is linked in the trade ledger
--   straight away (match_method PICKER), with no name matching. Linking is
--   done in insert_trade_assets, so corrections relink too.

-- ============================================================
-- 1. Members: a team's players for the picker
-- ============================================================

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
      and player_status(h.team_id, h.is_free_agent, h.is_on_ir, h.is_on_practice_squad) in ('ROSTER', 'IR', 'PRACTICE SQUAD')
    order by h.roster_id, h.received_at desc;
$$;

-- ============================================================
-- 2. Trade assets: same as 20261127040000, plus the picker's ledger link
-- ============================================================

create or replace function public.insert_trade_assets(p_trade_id uuid, p_revision integer, p_trade jsonb)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_count integer := 0;
    v_side text;
    v_key text;
    v_asset jsonb;
    v_index integer;
    v_type text;
    v_league uuid;
    v_roster bigint;
    v_snapshot uuid;
begin
    select t.league_id into v_league from trades t where t.id = p_trade_id;

    foreach v_key in array array['user_team_assets', 'cpu_team_assets'] loop
        v_side := case when v_key = 'user_team_assets' then 'SUBMITTING' else 'OTHER' end;

        if jsonb_typeof(p_trade -> v_key) <> 'array' then
            continue;
        end if;

        v_index := 0;

        for v_asset in select value from jsonb_array_elements(p_trade -> v_key) loop
            v_index := v_index + 1;
            v_type := case when v_asset ->> 'type' = 'Draft Pick' then 'Draft Pick' else 'Player' end;

            insert into trade_assets (
                trade_id, revision, side, position_in_side, asset_type,
                name, pick, timing, ovr, age, pos, dev, cap_hit_m,
                years_remaining, years_in_league, role_current, role_projected, value, pick_id
            )
            values (
                p_trade_id, p_revision, v_side, v_index, v_type,
                nullif(left(trim(coalesce(v_asset ->> 'name', '')), 80), ''),
                case when v_type = 'Draft Pick' then nullif(trim(coalesce(v_asset ->> 'pick', '')), '') end,
                case when v_type = 'Draft Pick' then nullif(trim(coalesce(v_asset ->> 'timing', '')), '') end,
                case when v_type = 'Player' then try_int(v_asset ->> 'ovr', 0, 99) end,
                case when v_type = 'Player' then try_int(v_asset ->> 'age', 18, 60) end,
                case when v_type = 'Player' then nullif(trim(coalesce(v_asset ->> 'pos', '')), '') end,
                case when v_type = 'Player' then nullif(trim(coalesce(v_asset ->> 'dev', '')), '') end,
                case when v_type = 'Player' then try_cap(v_asset ->> 'cap') end,
                case when v_type = 'Player' then try_int(v_asset ->> 'years', 1, 10) end,
                case when v_type = 'Player' then try_int(v_asset ->> 'league', 0, 40) end,
                case when v_type = 'Player' then nullif(trim(coalesce(v_asset ->> 'current', '')), '') end,
                case when v_type = 'Player' then nullif(trim(coalesce(v_asset ->> 'projected', '')), '') end,
                case when jsonb_typeof(v_asset -> 'value') = 'number' then (v_asset ->> 'value')::double precision end,
                case when v_type = 'Draft Pick' and (v_asset ->> 'pick_id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                     then (v_asset ->> 'pick_id')::uuid end
            );

            -- Web v4.5: a player chosen with the picker is linked in the ledger
            -- now (only if he is one of this league's players).
            if v_type = 'Player' and v_league is not null
               and (v_asset #>> '{source,roster_id}') ~ '^[0-9]{1,18}$' then
                v_roster := (v_asset #>> '{source,roster_id}')::bigint;
                v_snapshot := case when (v_asset #>> '{source,snapshot_id}') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                                   then (v_asset #>> '{source,snapshot_id}')::uuid end;
                if exists (select 1 from player_history h where h.league_id = v_league and h.roster_id = v_roster) then
                    if v_snapshot is not null and not exists (
                        select 1 from import_snapshots x where x.id = v_snapshot and x.league_id = v_league) then
                        v_snapshot := null;
                    end if;
                    insert into trade_ledger_links (trade_id, revision, side, position_in_side,
                        roster_id, match_status, match_method, matched_from, snapshot_id, set_by)
                    values (p_trade_id, p_revision, v_side, v_index,
                        v_roster, 'EXACT', 'PICKER', 'GIVING', v_snapshot, 'picker')
                    on conflict (trade_id, revision, side, position_in_side) do nothing;
                end if;
            end if;

            v_count := v_count + 1;
        end loop;
    end loop;

    return v_count;
end;
$$;

-- ============================================================
-- 3. Grants
-- ============================================================

revoke all on function public.league_roster_players(text, uuid) from public, anon, authenticated;
grant execute on function public.league_roster_players(text, uuid) to anon, authenticated, service_role;
revoke all on function public.insert_trade_assets(uuid, integer, jsonb) from public, anon, authenticated;
