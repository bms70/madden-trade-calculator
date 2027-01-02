-- Comparison and rollback with the previous ruleset, and automatic Mark current.
-- No ruleset change and no change to a stored trade's shape: Web v5.5 pages keep working.
--
-- 1. Every League trade was compared with Ruleset v4.4. From now on a trade on
--    the latest ruleset is compared with the one it replaced (v5.3 with v5.2);
--    a trade on any older ruleset is compared with the latest. Switching a
--    league back in Owner mode goes to the previous ruleset too, not v4.4.
--    v4.4 stays for correcting trades logged under it. The next ruleset only has
--    to change latest_ruleset() and ruleset_before().
-- 2. A commissioner's call belongs to the comparison it was made on. Calls made
--    against another ruleset show as earlier calls and leave the tally.
-- 3. A complete export becomes the league's current export by itself, as soon as
--    its rosters and standings are stored. Mark current stays for choosing another one.
-- Safe to run again.

-- ------------------------------------------------------------------ rulesets
create or replace function public.latest_ruleset()
returns text language sql immutable set search_path = public, pg_temp
as $$ select 'v5.3'::text $$;

create or replace function public.ruleset_before(p_ruleset text)
returns text language sql immutable set search_path = public, pg_temp
as $$
    select case p_ruleset when 'v5.3' then 'v5.2' when 'v5.2' then 'v5.1'
                          when 'v5.1' then 'v5.0' when 'v5.0' then 'v4.4' end
$$;

-- The ruleset a trade is compared with.
create or replace function public.ruleset_compared_with(p_ruleset text)
returns text language sql immutable set search_path = public, pg_temp
as $$
    select case when p_ruleset = latest_ruleset() then ruleset_before(latest_ruleset()) else latest_ruleset() end
$$;

create or replace function public.owner_set_official_ruleset(p_name text, p_ruleset text)
returns table (league_name text, official_ruleset text, changed boolean)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_league leagues%rowtype;
begin
    if p_ruleset is null or p_ruleset not in (latest_ruleset(), ruleset_before(latest_ruleset())) then
        raise exception 'Ruleset must be % or %. Reload the page if it offers another one.', ruleset_before(latest_ruleset()), latest_ruleset();
    end if;
    select * into v_league from leagues l where l.name_key = league_name_key(p_name) for update;
    if not found then raise exception 'League not found.'; end if;
    if v_league.official_ruleset = p_ruleset then
        return query select v_league.name, p_ruleset, false;
        return;
    end if;
    update leagues set official_ruleset = p_ruleset where id = v_league.id;
    insert into audit_events (trade_id, trade_number, action, administrator_name, reason, league_id, actor_role, details)
    values (null, null, 'RULESET_CHANGED', 'Owner', null, v_league.id, 'SITE_OWNER',
            jsonb_build_object('from', v_league.official_ruleset, 'to', p_ruleset));
    return query select v_league.name, p_ruleset, true;
end;
$$;

create or replace function public.owner_web_set_official_ruleset(
    p_token_sha256 text,
    p_league_id uuid,
    p_ruleset text,
    p_confirm_name text
)
returns table (league_name text, official_ruleset text, changed boolean)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_league leagues%rowtype;
begin
    perform owner_session_require(p_token_sha256);
    if p_ruleset is null or p_ruleset not in (latest_ruleset(), ruleset_before(latest_ruleset())) then
        raise exception 'Ruleset must be % or %. Reload the page if it offers another one.', ruleset_before(latest_ruleset()), latest_ruleset() using errcode = '22023';
    end if;
    select * into v_league from leagues l where l.id = p_league_id for update;
    if not found then
        raise exception 'League not found.' using errcode = 'P0002';
    end if;
    if p_confirm_name is null or league_name_key(p_confirm_name) <> v_league.name_key then
        raise exception 'Type the league name exactly to confirm.' using errcode = '22023';
    end if;
    if v_league.official_ruleset = p_ruleset then
        return query select v_league.name, p_ruleset, false;
        return;
    end if;
    update leagues set official_ruleset = p_ruleset where id = v_league.id;
    insert into audit_events (trade_id, trade_number, action, administrator_name, reason, league_id, actor_role, details)
    values (null, null, 'RULESET_CHANGED', 'Site owner', null, v_league.id, 'SITE_OWNER',
            jsonb_build_object('from', v_league.official_ruleset, 'to', p_ruleset, 'via', 'owner mode'));
    return query select v_league.name, p_ruleset, true;
end;
$$;

-- ------------------------------------------------------------------ comparisons
alter table public.shadow_calls add column if not exists compared_with text;
comment on column public.shadow_calls.compared_with is
    'The ruleset the trade was compared with when the call was made. V5_RIGHT means the newer of the two rulesets, V44_RIGHT the older.';
update public.shadow_calls c set compared_with = coalesce(t.shadow ->> 'ruleset', 'v5.0')
from public.trades t
where t.id = c.trade_id and c.compared_with is null and t.shadow is not null;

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
        insert into shadow_calls (trade_id, revision, call, note, called_by, compared_with)
        values (p_trade_id, p_revision, v_call, v_note, v_name, coalesce(v_trade.shadow ->> 'ruleset', 'v5.0'))
        on conflict (trade_id) do update
        set revision = excluded.revision, call = excluded.call, note = excluded.note,
            called_by = excluded.called_by, called_at = now(), compared_with = excluded.compared_with;
    end if;

    insert into audit_events (trade_id, trade_number, action, administrator_name, reason, league_id, actor_role, details)
    values (v_trade.id, v_trade.trade_number, 'SHADOW_CALL', v_name, v_note, p_league_id, 'COMMISSIONER',
            jsonb_build_object('call', v_call, 'revision', p_revision,
                               'official', v_trade.verdict, 'other', v_trade.shadow ->> 'verdict',
                               'ruleset', v_trade.ruleset_version, 'compared_with', v_trade.shadow ->> 'ruleset'));

    return query select v_call, p_revision;
end;
$$;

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
    stale_call text,
    ruleset_version text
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
           case when k.valid then c.call end,
           case when k.valid then c.note end,
           case when k.valid then c.called_by end,
           case when k.valid then c.called_at end,
           case when not k.valid then c.call end,
           tr.ruleset_version
    from trades tr
    join leagues l on l.id = tr.league_id and l.status = 'ACTIVE'
    left join league_teams st on st.id = tr.submitting_team_id
    left join league_teams ot on ot.id = tr.other_team_id
    left join shadow_calls c on c.trade_id = tr.id
    -- A call counts while the trade and what it's compared with are the same.
    left join lateral (select c.revision = tr.current_revision
                              and c.compared_with is not distinct from coalesce(tr.shadow ->> 'ruleset', 'v5.0') as valid) k on true
    where tr.league_id = p_league_id
      and tr.deleted_at is null
      and tr.review_status <> 'REVERSED'
    order by tr.trade_number desc;
$$;

create or replace function public.league_shadow_tally(p_league_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
    with rows as (
        select s.verdict, s.call, s.shadow, s.current_revision, s.ruleset_version,
               coalesce((select t ->> 'control' from jsonb_array_elements(case when jsonb_typeof(s.posture -> 'teams') = 'array' then s.posture -> 'teams' else '[]'::jsonb end) t where t ->> 'side' = 'A' limit 1), s.submitting_control) as ca,
               coalesce((select t ->> 'control' from jsonb_array_elements(case when jsonb_typeof(s.posture -> 'teams') = 'array' then s.posture -> 'teams' else '[]'::jsonb end) t where t ->> 'side' = 'B' limit 1), s.other_control) as cb
        from commissioner_shadow_list(p_league_id) s
    ),
    gate as (
        select * from rows
        where ((ca in ('USER', 'HUMAN') and cb = 'CPU') or (ca = 'CPU' and cb in ('USER', 'HUMAN')))
          and shadow is not null and (shadow ->> 'revision')::integer = current_revision
          and coalesce(shadow ->> 'ruleset', 'v5.0') = ruleset_compared_with(ruleset_version)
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

-- Every contract curve the league has used, oldest first. An older trade is
-- compared on the curve it was judged with, not today's.
create or replace function public.league_contract_curves(p_name text)
returns table (curve_id uuid, fitted_at timestamptz, curve jsonb)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
    select c.id, c.fitted_at, c.curve
    from leagues l
    join contract_curves c on c.league_id = l.id
    where l.status = 'ACTIVE' and l.name_key = league_name_key(p_name)
    order by c.fitted_at;
$$;

-- ------------------------------------------------------------------ automatic Mark current
alter table public.import_snapshots add column if not exists auto_marked_at timestamptz;
comment on column public.import_snapshots.auto_marked_at is
    'When this export became current by itself. Each export does that once, so a commissioner''s later choice stands.';

create or replace function public.auto_mark_snapshot_current(p_snapshot_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_snap import_snapshots%rowtype;
    v_now import_snapshots%rowtype;
    v_league leagues%rowtype;
    v_teams integer;
begin
    select * into v_snap from import_snapshots s where s.id = p_snapshot_id;
    if not found or v_snap.auto_marked_at is not null or v_snap.status = 'REJECTED'
       or not coalesce((v_snap.diagnostics ->> 'complete')::boolean, false)
       or v_snap.season is null or v_snap.stage_index is null or v_snap.week is null then
        return false;
    end if;

    -- Received isn't enough: every roster and record must be stored too.
    v_teams := (v_snap.diagnostics ->> 'teams_in_league')::integer;
    if coalesce(v_teams, 0) = 0
       or (select count(distinct h.team_id) from player_history h
           where h.snapshot_id = p_snapshot_id and h.team_id is not null) < v_teams
       or (select count(distinct h.team_id) from team_history h where h.snapshot_id = p_snapshot_id) < v_teams then
        return false;
    end if;

    select * into v_league from leagues l where l.id = v_snap.league_id and l.status = 'ACTIVE' for update;
    if not found then return false; end if;

    if v_league.current_snapshot_id is not distinct from p_snapshot_id then
        update import_snapshots set auto_marked_at = now() where id = p_snapshot_id;
        return false;
    end if;

    -- Never back to an earlier season, stage (0 preseason, 1 season, 2 offseason) or week.
    select * into v_now from import_snapshots s where s.id = v_league.current_snapshot_id;
    if found and ((v_snap.season, v_snap.stage_index, v_snap.week)
                  < (coalesce(v_now.season, 0), coalesce(v_now.stage_index, 0), coalesce(v_now.week, 0))
                  or v_snap.first_received_at < v_now.first_received_at) then
        return false;
    end if;

    update leagues
    set current_snapshot_id = p_snapshot_id, current_snapshot_marked_at = now(),
        current_snapshot_marked_by = 'Automatic (complete export)'
    where id = v_league.id;
    update import_snapshots set auto_marked_at = now() where id = p_snapshot_id;

    insert into audit_events (trade_id, trade_number, action, administrator_name, reason, league_id, actor_role, details)
    values (null, null, 'SNAPSHOT_MARKED_CURRENT', 'Automatic (complete export)', null, v_league.id, 'SYSTEM', jsonb_build_object(
        'received_at', v_snap.first_received_at, 'season', v_snap.season, 'week', v_snap.week,
        'complete', true, 'automatic', true));
    return true;
end;
$$;

create or replace function public.record_snallabot_payload(
    p_secret_sha256 text,
    p_platform text,
    p_external_league_id bigint,
    p_route text,
    p_body jsonb,
    p_body_sha256 text,
    p_content_length integer
)
returns table (
    snapshot_id uuid,
    snapshot_status text,
    is_duplicate boolean,
    request_count integer
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_league public.leagues%rowtype;
    v_snapshot_id uuid;
    v_payload_id uuid;
    v_inserted integer;
    v_new_snapshot boolean := false;
begin
    select * into v_league
    from leagues l
    where l.import_secret_sha256 = lower(p_secret_sha256)
      and l.status = 'ACTIVE';

    if not found then
        raise exception using errcode = 'P0002', message = 'Unknown import URL.';
    end if;

    if v_league.external_league_id is not null
       and v_league.external_league_id <> p_external_league_id then
        raise exception using errcode = '22023',
            message = 'This import URL belongs to a different league.';
    end if;

    -- Serialize requests for one league so a parallel burst can't open two snapshots.
    perform pg_advisory_xact_lock(hashtextextended(v_league.id::text, 0));

    if v_league.external_league_id is null or v_league.platform_label is null then
        update leagues
        set external_league_id = coalesce(external_league_id, p_external_league_id),
            platform_label = coalesce(platform_label, p_platform)
        where id = v_league.id;
    end if;

    select s.id into v_snapshot_id
    from import_snapshots s
    where s.league_id = v_league.id
      and s.status = 'RECEIVING'
      and s.last_received_at > now() - interval '10 minutes';

    if v_snapshot_id is null then
        update import_snapshots s
        set status = 'RECEIVED'
        where s.league_id = v_league.id and s.status = 'RECEIVING';

        insert into import_snapshots (league_id, source, platform_label, external_league_id)
        values (v_league.id, 'SNALLABOT', p_platform, p_external_league_id)
        returning id into v_snapshot_id;

        v_new_snapshot := true;
    end if;

    insert into import_payloads (snapshot_id, route, content_length, body_sha256, body)
    values (v_snapshot_id, p_route, p_content_length, lower(p_body_sha256), p_body)
    on conflict on constraint import_payloads_snapshot_id_route_body_sha256_key do nothing
    returning id into v_payload_id;

    get diagnostics v_inserted = row_count;

    update import_snapshots s
    set last_received_at = now(),
        request_count = s.request_count + 1,
        duplicate_count = s.duplicate_count + case when v_inserted = 0 then 1 else 0 end,
        total_bytes = s.total_bytes + case when v_inserted = 1 then p_content_length else 0 end
    where s.id = v_snapshot_id;

    perform refresh_import_diagnostics(v_snapshot_id);

    -- History never blocks an export: any error is recorded on the payload
    -- and the export is still stored. owner_build_import_history re-runs it.
    if v_inserted = 1 and (p_route ~ '^team/[0-9]+/roster$' or p_route in ('standings', 'leagueteams', 'freeagents/roster')) then
        begin
            perform build_payload_history(v_payload_id);
        exception when others then
            update import_payloads
            set history_status = 'FAILED', history_error = left(sqlerrm, 500), history_built_at = now()
            where id = v_payload_id;
        end;
    end if;

    -- A complete export becomes current by itself. Like history, a problem here
    -- never blocks the export; Mark current still works by hand.
    begin
        perform auto_mark_snapshot_current(v_snapshot_id);
    exception when others then
        raise warning 'Automatic Mark current failed: %', sqlerrm;
    end;

    if v_new_snapshot then
        perform trim_import_payloads(v_league.id, v_league.import_keep_full_snapshots);
    end if;

    return query
    select s.id, s.status, v_inserted = 0, s.request_count
    from import_snapshots s
    where s.id = v_snapshot_id;
end;
$$;
-- Replacing a function drops this setting (20261228190000), so set it again.
alter function public.record_snallabot_payload(text, text, bigint, text, jsonb, text, integer)
    set statement_timeout = '30s';

-- ------------------------------------------------------------------ permissions
revoke all on function public.latest_ruleset() from public, anon, authenticated;
revoke all on function public.ruleset_before(text) from public, anon, authenticated;
revoke all on function public.ruleset_compared_with(text) from public, anon, authenticated;
revoke all on function public.auto_mark_snapshot_current(uuid) from public, anon, authenticated;
revoke all on function public.league_contract_curves(text) from public, anon, authenticated;
grant execute on function public.league_contract_curves(text) to anon, authenticated, service_role;

