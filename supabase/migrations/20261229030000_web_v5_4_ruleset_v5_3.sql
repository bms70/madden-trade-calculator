-- Madden League Trade Calculator
-- Web Release v5.4: Ruleset v5.3 official (what moving up to one of the first 15
-- picks costs), v4.4 still in shadow and still the rollback. No stored trade
-- changes.
--
-- * trades.evaluation_mode allows TOP_PICK, the new path.
-- * leagues.official_ruleset allows v5.3, the new default. Leagues on v5.2 (or
--   earlier v5) move to v5.3 (audited RULESET_CHANGED as SYSTEM); a league
--   switched back to v4.4 stays on v4.4.
-- * Web v5.4 submissions must use the league's official ruleset. A page from
--   before v5.4 still submits v5.2; that's accepted until the cleanup, so this
--   can go live before the site does.
-- * Corrections keep the trade's own ruleset: v4.4 or v5.0 to v5.3.
-- * The owner's switch is v4.4 or v5.3.

alter table public.trades
    drop constraint trades_evaluation_mode_allowed,
    add constraint trades_evaluation_mode_allowed check (
        evaluation_mode in (
            'DRAFT_ONLY',
            'POSITIVE_PLAYER_TIE',
            'NO_ELIGIBLE_PLAYER',
            'DIRECTIONAL',
            'LIKE_FOR_LIKE_SWAP',
            'TOP_PICK'
        )
    );

alter table public.leagues
    drop constraint leagues_official_ruleset_allowed,
    add constraint leagues_official_ruleset_allowed check (official_ruleset in ('v4.4', 'v5.0', 'v5.1', 'v5.2', 'v5.3')),
    alter column official_ruleset set default 'v5.3';

with old as (
    select id, official_ruleset as was from public.leagues where official_ruleset in ('v5.0', 'v5.1', 'v5.2')
), moved as (
    update public.leagues l set official_ruleset = 'v5.3' from old where l.id = old.id returning l.id, old.was
)
insert into public.audit_events (trade_id, trade_number, action, administrator_name, reason, league_id, actor_role, details)
select null, null, 'RULESET_CHANGED', 'Web Release v5.4', null, id, 'SYSTEM',
       jsonb_build_object('from', was, 'to', 'v5.3', 'via', 'migration')
from moved;

-- Same as 20261228210000, plus Web v5.4.
create or replace function public.check_official_ruleset()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_official text;
begin
    if new.web_release in ('v5.0', 'v5.1', 'v5.2', 'v5.3', 'v5.4') and new.league_id is not null and new.current_revision = 0 then
        select l.official_ruleset into v_official from leagues l where l.id = new.league_id;
        -- An older page only knows its own ruleset. accept-trade decides which
        -- pages are still accepted (v5.3 until the cleanup).
        if v_official is distinct from new.ruleset_version
           and not (v_official = 'v5.3' and (
               (new.web_release = 'v5.3' and new.ruleset_version = 'v5.2')
               or (new.web_release = 'v5.2' and new.ruleset_version = 'v5.1')
               or (new.web_release in ('v5.0', 'v5.1') and new.ruleset_version = 'v5.0'))) then
            raise exception using errcode = '22023',
                message = format('This league uses Ruleset %s now. Reload the page and submit again.', v_official);
        end if;
    end if;
    return new;
end;
$$;

-- Same as 20261228210000, plus v5.3.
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
        if v_ruleset in ('v4.4', 'v5.0', 'v5.1', 'v5.2', 'v5.3') and new.ruleset_version is distinct from v_ruleset then
            raise exception using errcode = '22023',
                message = format('Correct this trade under Ruleset %s, the ruleset it was submitted under.', v_ruleset);
        end if;
    end if;
    return new;
end;
$$;

-- Same as 20261228210000: the switch is v4.4 or v5.3.
create or replace function public.owner_set_official_ruleset(p_name text, p_ruleset text)
returns table (league_name text, official_ruleset text, changed boolean)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_league leagues%rowtype;
begin
    -- A page from before Web v5.4 still says v5.2 for "the v5 ruleset".
    if p_ruleset in ('v5.0', 'v5.1', 'v5.2') then p_ruleset := 'v5.3'; end if;
    if p_ruleset is null or p_ruleset not in ('v4.4', 'v5.3') then
        raise exception 'Ruleset must be v4.4 or v5.3.';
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

-- Same as 20261228210000: the switch is v4.4 or v5.3.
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
    -- A page from before Web v5.4 still says v5.2 for "the v5 ruleset".
    if p_ruleset in ('v5.0', 'v5.1', 'v5.2') then p_ruleset := 'v5.3'; end if;
    if p_ruleset is null or p_ruleset not in ('v4.4', 'v5.3') then
        raise exception 'Ruleset must be v4.4 or v5.3.' using errcode = '22023';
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
