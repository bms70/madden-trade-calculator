-- Madden League Trade Calculator
-- Web Release v5.0 (Phase 9), session 3: Owner mode, part 1
--
-- * Sign in with GitHub. The site owner is one GitHub user ID (fixed, survives
--   a rename), set from the SQL Editor with owner_set_github_user. The owner
--   function checks the GitHub sign-in and starts an owner session; the
--   browser keeps only a random token, and the database keeps its SHA-256.
-- * A session ends on Sign out, on Sign out everywhere (every session), or
--   after 30 days without use. Every owner action checks the session and
--   that it still belongs to the current owner entry.
-- * The owner's league list, the per-league official ruleset (typed league
--   name to confirm, audited RULESET_CHANGED), and Commissioner access in
--   every league with no password (audited COMMISSIONER_OPENED_BY_OWNER;
--   commissioner actions in that session are recorded as the site owner).
-- Fallback if GitHub access is lost: the SQL owner commands still work in
-- the SQL Editor, including owner_set_github_user.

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
            'RULESET_CHANGED', 'COMMISSIONER_OPENED_BY_OWNER'
        )
    );

-- ============================================================
-- 1. The owner entry and owner sessions
-- ============================================================

create table public.site_owner (
    id boolean primary key default true check (id),
    github_user_id text not null check (github_user_id ~ '^[0-9]{1,20}$'),
    github_login text,
    set_at timestamptz not null default now()
);

create table public.owner_sessions (
    id uuid primary key default gen_random_uuid(),
    token_sha256 text not null unique check (token_sha256 ~ '^[0-9a-f]{64}$'),
    github_user_id text not null,
    github_login text,
    user_agent text,
    created_at timestamptz not null default now(),
    last_used_at timestamptz not null default now(),
    ended_at timestamptz
);

create index owner_sessions_open_idx on public.owner_sessions (github_user_id) where ended_at is null;

alter table public.site_owner enable row level security;
alter table public.owner_sessions enable row level security;
revoke all on table public.site_owner from public, anon, authenticated;
revoke all on table public.owner_sessions from public, anon, authenticated;

-- SQL Editor only: who the site owner is. Changing it ends every session of
-- any other GitHub user.
create or replace function public.owner_set_github_user(p_github_user_id text, p_github_login text default null)
returns table (github_user_id text, github_login text, sessions_ended integer)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_ended integer;
begin
    if p_github_user_id is null or p_github_user_id !~ '^[0-9]{1,20}$' then
        raise exception 'GitHub user ID must be the number from api.github.com/users/<login> (the "id" field).'
            using errcode = '22023';
    end if;
    insert into site_owner (id, github_user_id, github_login, set_at)
    values (true, p_github_user_id, nullif(trim(p_github_login), ''), now())
    on conflict (id) do update
        set github_user_id = excluded.github_user_id,
            github_login = excluded.github_login,
            set_at = now();
    update owner_sessions s set ended_at = now()
    where s.ended_at is null and s.github_user_id <> p_github_user_id;
    get diagnostics v_ended = row_count;
    return query select p_github_user_id, nullif(trim(p_github_login), ''), v_ended;
end;
$$;

-- A session is valid while it hasn't ended, was used in the last 30 days, and
-- belongs to the current owner entry.
create or replace function public.owner_session_valid(p_token_sha256 text)
returns owner_sessions
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_session owner_sessions%rowtype;
begin
    select s.* into v_session
    from owner_sessions s
    join site_owner o on o.github_user_id = s.github_user_id
    where s.token_sha256 = p_token_sha256
      and s.ended_at is null
      and s.last_used_at > now() - interval '30 days'
    for update of s;
    if not found then
        return null;
    end if;
    update owner_sessions s set last_used_at = now() where s.id = v_session.id;
    v_session.last_used_at := now();
    return v_session;
end;
$$;

-- Raises when the session isn't valid (the owner function answers 401).
create or replace function public.owner_session_require(p_token_sha256 text)
returns owner_sessions
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_session owner_sessions%rowtype;
begin
    v_session := owner_session_valid(p_token_sha256);
    if v_session.id is null then
        raise exception 'Owner sign-in required.' using errcode = '28000';
    end if;
    return v_session;
end;
$$;

-- Called by the owner function after it has checked the GitHub sign-in.
create or replace function public.owner_session_start(
    p_token_sha256 text,
    p_github_user_id text,
    p_github_login text,
    p_user_agent text
)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_owner site_owner%rowtype;
begin
    if p_token_sha256 is null or p_token_sha256 !~ '^[0-9a-f]{64}$' then
        raise exception 'Invalid session token.' using errcode = '22023';
    end if;
    select * into v_owner from site_owner where id;
    if not found then
        return 'NOT_SET';
    end if;
    if p_github_user_id is distinct from v_owner.github_user_id then
        return 'NOT_OWNER';
    end if;
    insert into owner_sessions (token_sha256, github_user_id, github_login, user_agent)
    values (p_token_sha256, p_github_user_id, nullif(trim(p_github_login), ''), left(p_user_agent, 300));
    update site_owner set github_login = coalesce(nullif(trim(p_github_login), ''), github_login) where id;
    return 'OK';
end;
$$;

create or replace function public.owner_session_check(p_token_sha256 text)
returns table (valid boolean, github_login text, last_used_at timestamptz, open_sessions integer)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_session owner_sessions%rowtype;
begin
    v_session := owner_session_valid(p_token_sha256);
    if v_session.id is null then
        return query select false, null::text, null::timestamptz, 0;
        return;
    end if;
    return query
        select true, v_session.github_login, v_session.last_used_at,
               (select count(*)::integer from owner_sessions s
                where s.github_user_id = v_session.github_user_id and s.ended_at is null
                  and s.last_used_at > now() - interval '30 days');
end;
$$;

-- Sign out (this browser) or everywhere (every open session of the owner).
create or replace function public.owner_sign_out(p_token_sha256 text, p_everywhere boolean default false)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_session owner_sessions%rowtype;
    v_ended integer;
begin
    select * into v_session from owner_sessions s where s.token_sha256 = p_token_sha256;
    if not found then
        return 0;
    end if;
    if p_everywhere then
        perform owner_session_require(p_token_sha256);
        update owner_sessions s set ended_at = now()
        where s.github_user_id = v_session.github_user_id and s.ended_at is null;
    else
        update owner_sessions s set ended_at = now() where s.id = v_session.id and s.ended_at is null;
    end if;
    get diagnostics v_ended = row_count;
    return v_ended;
end;
$$;

-- ============================================================
-- 2. Owner actions from the website
-- ============================================================

create or replace function public.owner_web_leagues(p_token_sha256 text)
returns table (
    league_id uuid,
    league_name text,
    status text,
    official_ruleset text,
    password_set boolean,
    teams integer,
    human_teams integer,
    active_trades integer,
    unreviewed integer,
    snallabot_connected boolean,
    latest_export timestamptz,
    latest_export_status text,
    latest_export_complete boolean,
    created_at timestamptz
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
    perform owner_session_require(p_token_sha256);
    return query
    select
        l.id,
        l.name,
        l.status,
        l.official_ruleset,
        l.commissioner_password_hash is not null,
        (select count(*)::integer from league_teams t where t.league_id = l.id),
        (select count(*)::integer from league_teams t where t.league_id = l.id and t.controlled_by = 'USER'),
        (select count(*)::integer from trades tr where tr.league_id = l.id and tr.deleted_at is null),
        (select count(*)::integer from trades tr
          where tr.league_id = l.id and tr.deleted_at is null and tr.review_status = 'UNREVIEWED'),
        l.import_secret_sha256 is not null,
        x.first_received_at,
        x.status,
        x.complete,
        l.created_at
    from leagues l
    left join lateral (
        select v.first_received_at, v.status, v.complete
        from import_snapshot_summary v
        where v.league_id = l.id
        order by v.first_received_at desc
        limit 1
    ) x on true
    order by l.created_at;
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
    if p_ruleset not in ('v4.4', 'v5.0') then
        raise exception 'Ruleset must be v4.4 or v5.0.' using errcode = '22023';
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

-- Commissioner access in any league. Audited once per league per 30 minutes,
-- so reopening the tab doesn't flood the log.
create or replace function public.owner_web_open_commissioner(p_token_sha256 text, p_league_id uuid)
returns table (league_id uuid, league_name text)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_league leagues%rowtype;
begin
    perform owner_session_require(p_token_sha256);
    select * into v_league from leagues l where l.id = p_league_id;
    if not found then
        raise exception 'League not found.' using errcode = 'P0002';
    end if;
    if not exists (
        select 1 from audit_events a
        where a.league_id = v_league.id and a.action = 'COMMISSIONER_OPENED_BY_OWNER'
          and a.occurred_at > now() - interval '30 minutes'
    ) then
        insert into audit_events (trade_id, trade_number, action, administrator_name, reason, league_id, actor_role, details)
        values (null, null, 'COMMISSIONER_OPENED_BY_OWNER', 'Site owner', null, v_league.id, 'SITE_OWNER', '{}'::jsonb);
    end if;
    return query select v_league.id, v_league.name;
end;
$$;

-- Commissioner actions taken in an owner-opened session arrive with the name
-- "Site owner" (the owner function sets it, and refuses that name from anyone
-- else); they are recorded with the SITE_OWNER role.
create or replace function public.audit_events_owner_role()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
    if new.actor_role = 'COMMISSIONER' and new.administrator_name = 'Site owner' then
        new.actor_role := 'SITE_OWNER';
    end if;
    return new;
end;
$$;

create trigger audit_events_owner_role
    before insert on public.audit_events
    for each row execute function public.audit_events_owner_role();

-- ============================================================
-- 3. Grants
-- ============================================================

revoke all on function public.owner_set_github_user(text, text) from public, anon, authenticated, service_role;
revoke all on function public.owner_session_valid(text) from public, anon, authenticated, service_role;
revoke all on function public.owner_session_require(text) from public, anon, authenticated, service_role;
revoke all on function public.audit_events_owner_role() from public, anon, authenticated;

revoke all on function public.owner_session_start(text, text, text, text) from public, anon, authenticated;
revoke all on function public.owner_session_check(text) from public, anon, authenticated;
revoke all on function public.owner_sign_out(text, boolean) from public, anon, authenticated;
revoke all on function public.owner_web_leagues(text) from public, anon, authenticated;
revoke all on function public.owner_web_set_official_ruleset(text, uuid, text, text) from public, anon, authenticated;
revoke all on function public.owner_web_open_commissioner(text, uuid) from public, anon, authenticated;

grant execute on function public.owner_session_start(text, text, text, text) to service_role;
grant execute on function public.owner_session_check(text) to service_role;
grant execute on function public.owner_sign_out(text, boolean) to service_role;
grant execute on function public.owner_web_leagues(text) to service_role;
grant execute on function public.owner_web_set_official_ruleset(text, uuid, text, text) to service_role;
grant execute on function public.owner_web_open_commissioner(text, uuid) to service_role;
