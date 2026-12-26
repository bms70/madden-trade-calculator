-- Madden League Trade Calculator
-- Fix on Web Release v5.2: last season's record counts in the offseason.
-- Rulesets, valuation, stored trades and pick ownership are unchanged.
--
-- Trade posture uses each team's record. The rule (Ruleset v5.0, kept in v5.1)
-- is that last season's record counts after the season and fades out by
-- preseason week 3, but league_posture_inputs only read the record in the
-- league's current export. If Madden resets records to 0-0, or counts
-- preseason games, every team would read as Bubble or on the wrong record.
--
-- * Regular season and playoffs: the current export's record, as before.
-- * Offseason and preseason (stage_index other than 1), or a 0-0 record later
--   than week 3: the team's last regular-season record saved in team_history.
--   It must be from the same season or the one before.
-- * If there is no such record: the current export's, as before.
-- * Two new columns say so: last_season, and record_season. Season, stage and
--   week still describe the current export, so the timing weight is unchanged.
--
-- Pages from before this fix ignore the new columns and get the right record.

drop function public.league_posture_inputs(text);

create function public.league_posture_inputs(p_name text)
returns table (
    team_id uuid,
    abbreviation text,
    wins integer,
    losses integer,
    ties integer,
    season integer,
    stage_index integer,
    week integer,
    received_at timestamptz,
    is_current boolean,
    last_season boolean,
    record_season integer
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
        select s.id, s.first_received_at, coalesce(s.id = lg.current_snapshot_id, false) as is_current
        from lg join import_snapshots s on s.id = coalesce(lg.current_snapshot_id, (
            select x.id from import_snapshots x
            where x.league_id = lg.id and exists (select 1 from team_history h where h.snapshot_id = x.id)
            order by x.first_received_at desc limit 1))
    ),
    now_row as (
        select distinct on (lt.id)
               lt.id as lt_id, lt.abbreviation as abbr, h.league_id, h.wins, h.losses, h.ties,
               h.season, h.stage_index, h.week, h.received_at as row_at,
               snap.first_received_at, snap.is_current
        from snap
        join team_history h on h.snapshot_id = snap.id
        join league_teams lt on lt.id = league_team_of(h.league_id, h.team_id)
        order by lt.id, h.received_at desc
    )
    select n.lt_id, n.abbr,
           case when f.season is null then n.wins else f.wins end,
           case when f.season is null then n.losses else f.losses end,
           case when f.season is null then n.ties else f.ties end,
           n.season, n.stage_index, n.week, n.first_received_at, n.is_current,
           f.season is not null,
           coalesce(f.season, n.season)
    from now_row n
    left join lateral (
        select h.season, h.wins, h.losses, h.ties
        from team_history h
        where (n.stage_index is distinct from 1
               or (coalesce(n.wins, 0) + coalesce(n.losses, 0) + coalesce(n.ties, 0) = 0 and coalesce(n.week, 0) > 3))
          and h.league_id = n.league_id
          and h.stage_index = 1
          and coalesce(h.wins, 0) + coalesce(h.losses, 0) + coalesce(h.ties, 0) > 0
          and h.season is not null
          and h.season between coalesce(n.season, h.season) - 1 and coalesce(n.season, h.season)
          and h.received_at <= n.row_at
          and league_team_of(h.league_id, h.team_id) = n.lt_id
        order by h.season desc, h.week desc nulls last, h.received_at desc
        limit 1
    ) f on true
    order by n.lt_id;
$$;

revoke all on function public.league_posture_inputs(text) from public, anon, authenticated;
grant execute on function public.league_posture_inputs(text) to anon, authenticated, service_role;
