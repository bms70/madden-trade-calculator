-- Madden League Trade Calculator
-- Fix on Web Release v5.2: a complete export can be marked current right away.
-- Rulesets, valuation, trades and pick ownership are unchanged.
--
-- Mark current refused any export that had received something in the last 10
-- minutes, so nobody marked one that was still arriving. A complete export (every
-- roster, the standings and the team list) usually takes about a minute, so the
-- rest of the wait did nothing, and sending it again started the wait over.
--
-- * Complete: Mark current works right away. Anything that arrives later joins the
--   same export.
-- * Not complete: the 10-minute wait stays.
--
-- The import still uses 10 quiet minutes to tell one export from the next. The
-- function is otherwise the same as in 20261127040000.

create or replace function public.commissioner_mark_snapshot_current(
    p_league_id uuid, p_snapshot_id uuid, p_commissioner_name text
)
returns table (snapshot_id uuid, season integer, week integer, changed boolean)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_snap import_snapshots%rowtype;
    v_league leagues%rowtype;
    v_name text := trim(coalesce(p_commissioner_name, ''));
begin
    if length(v_name) not between 1 and 60 then
        raise exception using errcode = '22023', message = 'Commissioner name must be 1 to 60 characters.';
    end if;

    select * into v_league from leagues l where l.id = p_league_id and l.status = 'ACTIVE' for update;
    if not found then
        raise exception using errcode = 'P0002', message = 'League not found.';
    end if;

    select * into v_snap from import_snapshots s where s.id = p_snapshot_id and s.league_id = p_league_id;
    if not found then
        raise exception using errcode = 'P0002', message = 'Export not found in this league.';
    end if;
    if v_snap.status = 'RECEIVING' and v_snap.last_received_at > now() - interval '10 minutes'
       and not coalesce((v_snap.diagnostics ->> 'complete')::boolean, false) then
        raise exception using errcode = '22023', message = 'This export is still arriving. Try again in a few minutes.';
    end if;

    if v_league.current_snapshot_id is not distinct from p_snapshot_id then
        return query select v_snap.id, v_snap.season, v_snap.week, false;
        return;
    end if;

    update leagues
    set current_snapshot_id = p_snapshot_id, current_snapshot_marked_at = now(), current_snapshot_marked_by = v_name
    where id = p_league_id;

    insert into audit_events (trade_id, trade_number, action, administrator_name, reason, league_id, actor_role, details)
    values (null, null, 'SNAPSHOT_MARKED_CURRENT', v_name, null, p_league_id, 'COMMISSIONER', jsonb_build_object(
        'received_at', v_snap.first_received_at, 'season', v_snap.season, 'week', v_snap.week,
        'complete', coalesce((v_snap.diagnostics ->> 'complete')::boolean, false)));

    return query select v_snap.id, v_snap.season, v_snap.week, true;
end;
$$;
