-- Madden League Trade Calculator
-- Web Release v5.0 (Phase 9): Ruleset v5.0 official, v4.4 in shadow
--
-- * leagues.official_ruleset: the ruleset members see in each league
--   ('v5.0' by default; the site owner can switch a league back to 'v4.4'
--   with owner_set_official_ruleset, audited RULESET_CHANGED). The other
--   ruleset always runs in shadow.
-- * league_lookup returns it, so the page loads the right engine.
-- * submit_league_trade: a Web v5.0 submission must use the league's
--   official ruleset. Earlier releases (v4.5) keep working until the cleanup.
-- * commissioner_shadow_list returns each trade's ruleset_version, so the
--   Shadow panel compares official with shadow whichever they are.
-- Corrections keep the trade's own ruleset (checked by review-trade).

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
            'RULESET_CHANGED'
        )
    );

alter table public.leagues
    add column official_ruleset text not null default 'v5.0',
    add constraint leagues_official_ruleset_allowed check (official_ruleset in ('v4.4', 'v5.0'));

-- ============================================================
-- 1. League lookup adds the official ruleset
-- ============================================================

drop function public.league_lookup(text);

create function public.league_lookup(p_name text)
returns table (league_id uuid, league_name text, madden_version text, current_draft_year integer, official_ruleset text)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
    select l.id, l.name, l.madden_version, l.current_draft_year, l.official_ruleset
    from leagues l
    where l.status = 'ACTIVE' and l.name_key = league_name_key(p_name);
$$;

-- ============================================================
-- 2. Submit: a v5.0 page must use the league's official ruleset
-- ============================================================

create or replace function public.check_official_ruleset()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_official text;
begin
    if new.web_release = 'v5.0' and new.league_id is not null and new.current_revision = 0 then
        select l.official_ruleset into v_official from leagues l where l.id = new.league_id;
        if v_official is distinct from new.ruleset_version then
            raise exception using errcode = '22023',
                message = format('This league uses Ruleset %s now. Reload the page and submit again.', v_official);
        end if;
    end if;
    return new;
end;
$$;

create trigger trades_official_ruleset
    before insert on public.trades
    for each row execute function public.check_official_ruleset();

-- A correction keeps the trade's own ruleset (decided 2026-11-29): a trade
-- logged under v4.4 is corrected under v4.4, one under v5.0 under v5.0. The
-- trade row keeps its submitted ruleset; each revision records the one it was
-- judged under, so the check is on the new revision. (Trades from before v4.4,
-- e.g. v4.2, are corrected under v4.4 as before.)
create or replace function public.check_correction_ruleset()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_ruleset text;
begin
    if new.revision > 0 then
        select t.ruleset_version into v_ruleset from trades t where t.id = new.trade_id;
        if v_ruleset in ('v4.4', 'v5.0') and new.ruleset_version is distinct from v_ruleset then
            raise exception using errcode = '22023',
                message = format('Correct this trade under Ruleset %s, the ruleset it was submitted under.', v_ruleset);
        end if;
    end if;
    return new;
end;
$$;

create trigger trade_revisions_correction_ruleset
    before insert on public.trade_revisions
    for each row execute function public.check_correction_ruleset();

-- ============================================================
-- 3. Owner SQL: switch a league's official ruleset (rollback)
-- ============================================================

create or replace function public.owner_set_official_ruleset(p_name text, p_ruleset text)
returns table (league_name text, official_ruleset text, changed boolean)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_league leagues%rowtype;
begin
    if p_ruleset not in ('v4.4', 'v5.0') then
        raise exception 'Ruleset must be v4.4 or v5.0.';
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

-- ============================================================
-- 4. Shadow list adds each trade's ruleset
-- ============================================================

drop function public.commissioner_shadow_list(uuid);

create function public.commissioner_shadow_list(p_league_id uuid)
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
           case when c.revision = tr.current_revision then c.call end,
           case when c.revision = tr.current_revision then c.note end,
           case when c.revision = tr.current_revision then c.called_by end,
           case when c.revision = tr.current_revision then c.called_at end,
           case when c.revision <> tr.current_revision then c.call end,
           tr.ruleset_version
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

-- ============================================================
-- 5. Grants
-- ============================================================

revoke all on function public.league_lookup(text) from public, anon, authenticated;
grant execute on function public.league_lookup(text) to anon, authenticated, service_role;
revoke all on function public.commissioner_shadow_list(uuid) from public, anon, authenticated;
grant execute on function public.commissioner_shadow_list(uuid) to service_role;
revoke all on function public.owner_set_official_ruleset(text, text) from public, anon, authenticated, service_role;
revoke all on function public.check_official_ruleset() from public, anon, authenticated;
revoke all on function public.check_correction_ruleset() from public, anon, authenticated;
