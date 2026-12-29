-- Madden League Trade Calculator
-- Full team names. Madden's team list has two names: nickName is sometimes
-- shorthand (Jags, G-Men, Bolts) and displayName is the full one (Jaguars,
-- Giants, Chargers). The site used nickName; it now uses displayName, and the
-- teams already stored are corrected. Trade History reads the current name, so
-- older trades show it too. Relocated and renamed teams keep their own names.

update public.league_teams t
set nickname = n.full_name, updated_at = now()
from (values
    ('Miami', 'Phins', 'Dolphins'), ('New England', 'Pats', 'Patriots'),
    ('Jacksonville', 'Jags', 'Jaguars'), ('Los Angeles', 'Bolts', 'Chargers'),
    ('New York', 'G-Men', 'Giants'), ('Green Bay', 'Pack', 'Packers'),
    ('Minnesota', 'Vikes', 'Vikings'), ('Tampa Bay', 'Bucs', 'Buccaneers'),
    ('San Francisco', 'Niners', '49ers')
) n(city, short_name, full_name)
where t.city_name = n.city and t.nickname = n.short_name;

-- Same as 20261125010000, except displayName comes first.
create or replace function public.owner_load_teams(p_name text)
returns table (abbreviation text, team text, division text, controlled_by text, change text)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_league leagues%rowtype := owner_find_league(p_name);
    v_body jsonb;
    v_received timestamptz;
    v_count integer;
begin
    -- Madden can hand out new team IDs. Record the newest list's IDs against the
    -- existing teams first (by abbreviation), so they're updated, not re-added.
    perform map_league_team_ids(p.id)
    from import_payloads p
    join import_snapshots s on s.id = p.snapshot_id
    where s.league_id = v_league.id and p.route = 'leagueteams' and p.body is not null
    order by p.received_at desc
    limit 1;

    select p.body, p.received_at into v_body, v_received
    from import_payloads p
    join import_snapshots s on s.id = p.snapshot_id
    where s.league_id = v_league.id
      and p.route = 'leagueteams'
      and p.body is not null
    order by p.received_at desc
    limit 1;

    if v_body is null or jsonb_typeof(v_body -> 'leagueTeamInfoList') is distinct from 'array' then
        raise exception using errcode = 'P0002',
            message = 'No Snallabot team list found for this league yet. Run an export from Snallabot first.';
    end if;

    drop table if exists owner_incoming;
    drop table if exists owner_changes;

    create temporary table owner_incoming on commit drop as
    select
        (t ->> 'teamId')::bigint as external_team_id,
        trim(t ->> 'abbrName') as abbreviation,
        trim(t ->> 'cityName') as city_name,
        trim(coalesce(nullif(t ->> 'displayName', ''), t ->> 'nickName')) as nickname,
        nullif(trim(t ->> 'divName'), '') as division,
        case when length(trim(coalesce(t ->> 'userName', ''))) > 0 then 'USER' else 'CPU' end as controlled_by,
        nullif(trim(coalesce(t ->> 'userName', '')), '') as owner_label
    from jsonb_array_elements(v_body -> 'leagueTeamInfoList') t
    where (t ->> 'teamId') ~ '^[0-9]+$'
      and length(trim(coalesce(t ->> 'abbrName', ''))) > 0;

    select count(*) into v_count from owner_incoming;
    if v_count = 0 then
        raise exception using errcode = '22023', message = 'The Snallabot team list is empty.';
    end if;

    create temporary table owner_changes (external_team_id bigint, change text) on commit drop;

    with upd as (
        update league_teams lt
        set abbreviation = i.abbreviation,
            city_name = i.city_name,
            nickname = i.nickname,
            division = i.division,
            controlled_by = i.controlled_by,
            owner_label = i.owner_label,
            updated_at = now()
        from owner_incoming i
        where lt.league_id = v_league.id
          and lt.external_team_id = i.external_team_id
          and (lt.abbreviation, lt.city_name, lt.nickname, lt.division, lt.controlled_by, lt.owner_label)
              is distinct from (i.abbreviation, i.city_name, i.nickname, i.division, i.controlled_by, i.owner_label)
        returning lt.external_team_id
    )
    insert into owner_changes select external_team_id, 'updated' from upd;

    with ins as (
        insert into league_teams (league_id, external_team_id, abbreviation, city_name, nickname,
                                  division, controlled_by, owner_label)
        select v_league.id, i.external_team_id, i.abbreviation, i.city_name, i.nickname,
               i.division, i.controlled_by, i.owner_label
        from owner_incoming i
        where not exists (select 1 from league_teams lt
                          where lt.league_id = v_league.id and lt.external_team_id = i.external_team_id)
        returning external_team_id
    )
    insert into owner_changes select external_team_id, 'added' from ins;

    perform owner_audit(v_league.id, 'TEAM_UPDATED', null, jsonb_build_object(
        'source', 'snallabot',
        'export_received_at', v_received,
        'added', (select count(*) from owner_changes oc where oc.change = 'added'),
        'updated', (select count(*) from owner_changes oc where oc.change = 'updated')));

    return query
    select lt.abbreviation, lt.city_name || ' ' || lt.nickname, lt.division, lt.controlled_by,
           coalesce(c.change, 'unchanged')
    from league_teams lt
    left join owner_changes c on c.external_team_id = lt.external_team_id
    where lt.league_id = v_league.id
    order by lt.division nulls last, lt.city_name;
end;
$$;

-- Same as 20261125010000, except a team is matched by either name.
create or replace function public.map_league_team_ids(p_payload_id uuid)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_payload import_payloads%rowtype;
    v_league uuid;
    v_newest boolean;
    v_t jsonb;
    v_ext bigint;
    v_team uuid;
    v_count integer := 0;
begin
    select * into v_payload from import_payloads where id = p_payload_id;
    if not found or v_payload.route <> 'leagueteams' then
        raise exception using errcode = '22023', message = 'Not a team list payload.';
    end if;
    if v_payload.body is null then
        raise exception using errcode = '22023',
            message = 'Payload body was trimmed by retention; history cannot be built.';
    end if;
    if jsonb_typeof(v_payload.body -> 'leagueTeamInfoList') is distinct from 'array' then
        raise exception using errcode = '22023', message = 'Team list payload has no leagueTeamInfoList.';
    end if;

    select s.league_id into v_league from import_snapshots s where s.id = v_payload.snapshot_id;

    v_newest := not exists (
        select 1 from import_payloads p
        join import_snapshots s on s.id = p.snapshot_id
        where s.league_id = v_league and p.route = 'leagueteams'
          and p.received_at > v_payload.received_at);

    for v_t in select value from jsonb_array_elements(v_payload.body -> 'leagueTeamInfoList') loop
        v_ext := import_int(v_t, 'teamId');
        continue when v_ext is null;

        v_team := null;
        select m.league_team_id into v_team from league_team_external_ids m
        where m.league_id = v_league and m.external_team_id = v_ext;
        if v_team is null then
            select lt.id into v_team from league_teams lt
            where lt.league_id = v_league and lt.external_team_id = v_ext;
        end if;
        if v_team is null then
            select lt.id into v_team from league_teams lt
            where lt.league_id = v_league
              and upper(lt.abbreviation) = upper(trim(coalesce(v_t ->> 'abbrName', '')));
        end if;
        if v_team is null then
            select lt.id into v_team from league_teams lt
            where lt.league_id = v_league
              and lower(lt.city_name) = lower(trim(coalesce(v_t ->> 'cityName', '')))
              and lower(lt.nickname) in (lower(trim(coalesce(v_t ->> 'displayName', ''))), lower(trim(coalesce(v_t ->> 'nickName', ''))))
            limit 1;
        end if;
        continue when v_team is null;

        insert into league_team_external_ids (league_id, external_team_id, league_team_id, first_seen_at, last_seen_at)
        values (v_league, v_ext, v_team, v_payload.received_at, v_payload.received_at)
        on conflict (league_id, external_team_id) do update
        set first_seen_at = least(league_team_external_ids.first_seen_at, excluded.first_seen_at),
            last_seen_at = greatest(league_team_external_ids.last_seen_at, excluded.last_seen_at);

        if v_newest then
            update league_teams set external_team_id = null, updated_at = now()
            where league_id = v_league and external_team_id = v_ext and id <> v_team;
            update league_teams set external_team_id = v_ext, updated_at = now()
            where id = v_team and external_team_id is distinct from v_ext;
        end if;

        v_count := v_count + 1;
    end loop;

    return v_count;
end;
$$;
