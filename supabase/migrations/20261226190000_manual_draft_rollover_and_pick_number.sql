-- Madden League Trade Calculator
-- Backend maintenance on Web Release v5.1. Rulesets, valuation, stored trades,
-- pick ownership and the site files are unchanged.
--
-- * The automatic draft rollover is off unless a league turns it on
--   (leagues.auto_draft_rollover, default false). Its signal counts rostered
--   players whose rookie year is the current draft year, but Madden labels the
--   CURRENT season's rookies with the next year (season 2027 rookies carry
--   rookieYear 2028). So the signal would have come true at the start of the
--   new league year, before the draft, and retired that draft's picks.
--   With it off, the hint in Commissioner -> Draft picks stays hidden too.
--   Draft complete works as before, and the contract curve still refits from
--   the first complete export after it.
-- * Import history keeps each player's draft pick number (draft_pick), and
--   fills it in for the exports whose raw data is still stored.

-- ============================================================
-- 1. Automatic draft rollover: off by default, per league
-- ============================================================

alter table public.leagues
    add column auto_draft_rollover boolean not null default false;

comment on column public.leagues.auto_draft_rollover is
    'Roll the draft over by itself when draft_rollover_signal finds the draft class. Off: rookieYear does not identify the new class reliably, so the commissioner selects Draft complete.';

-- Same as 20261130010000, plus the per-league switch. draft_rollover_due and
-- maybe_draft_rollover both read this, so off means no hint and no rollover.
create or replace function public.draft_rollover_signal(p_league_id uuid)
returns table (snapshot_id uuid, received_at timestamptz, season integer, rookies integer)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
    select x.id, x.first_received_at, x.season, r.n
    from leagues l
    join import_snapshots x on x.league_id = l.id
    cross join lateral (
        select count(*)::integer as n
        from player_history h
        where h.snapshot_id = x.id
          and h.rookie_year = l.current_draft_year
          and h.team_id is not null
          and not coalesce(h.is_free_agent, false)
    ) r
    where l.id = p_league_id
      and l.status = 'ACTIVE'
      and l.auto_draft_rollover
      and l.current_draft_year is not null
      and x.status <> 'REJECTED'
      and (x.status <> 'RECEIVING' or x.last_received_at < now() - interval '10 minutes')
      and coalesce((x.diagnostics ->> 'complete')::boolean, false)
      and x.season is not null and x.season >= l.current_draft_year
      and r.n >= 100
    order by x.first_received_at desc
    limit 1;
$$;

-- ============================================================
-- 2. Import history: draft pick number
-- ============================================================

alter table public.player_history
    add column draft_pick integer;

comment on column public.player_history.draft_round is
    'As exported, one higher than the real round (2 = round 1). 64 = undrafted. In a league started with a fantasy draft, the original players carry their fantasy-draft round.';
comment on column public.player_history.draft_pick is
    'As exported, pick within the round, one higher than the real pick (2 = pick 1). 0 = undrafted.';

-- Same as 20261130010000, plus draftPick.
create or replace function public.build_payload_history(p_payload_id uuid)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_payload import_payloads%rowtype;
    v_league_id uuid;
    v_route_team bigint;
    v_rows integer := 0;
begin
    select * into v_payload from import_payloads where id = p_payload_id;
    if not found then
        raise exception using errcode = 'P0002', message = 'No such payload.';
    end if;
    if v_payload.body is null then
        raise exception using errcode = '22023',
            message = 'Payload body was trimmed by retention; history cannot be built.';
    end if;

    select s.league_id into v_league_id from import_snapshots s where s.id = v_payload.snapshot_id;

    if v_payload.route ~ '^team/[0-9]+/roster$' or v_payload.route = 'freeagents/roster' then
        v_route_team := substring(v_payload.route from '^team/([0-9]+)/roster$')::bigint;

        -- A team roster must have a player list; a missing free-agent list means none.
        if v_payload.route <> 'freeagents/roster'
           and jsonb_typeof(v_payload.body -> 'rosterInfoList') is distinct from 'array' then
            raise exception using errcode = '22023', message = 'Roster payload has no rosterInfoList.';
        end if;

        delete from player_history where payload_id = p_payload_id;

        insert into player_history (
            payload_id, roster_id, league_id, snapshot_id, received_at,
            team_id, first_name, last_name, position, jersey_num,
            ovr, age, dev_trait, years_pro, cap_hit, contract_years_left,
            is_on_practice_squad, is_on_ir, is_active, is_free_agent,
            scheme_ovr, experience_points, skill_points, legacy_score,
            injury_rating, injury_type, injury_length,
            speed, acceleration, agility, strength, awareness, stamina, toughness,
            height, weight, birth_year, birth_month, birth_day,
            contract_length, contract_salary, contract_bonus,
            cap_release_penalty, cap_release_net_savings, re_sign_status,
            rookie_year, draft_round, draft_pick
        )
        select distinct on (import_int(p, 'rosterId'))
            p_payload_id, import_int(p, 'rosterId'), v_league_id, v_payload.snapshot_id, v_payload.received_at,
            case when v_payload.route = 'freeagents/roster' then null
                 else coalesce(import_int(p, 'teamId'), v_route_team) end,
            left(p ->> 'firstName', 60), left(p ->> 'lastName', 60), left(p ->> 'position', 8),
            import_int(p, 'jerseyNum'),
            import_int(p, 'playerBestOvr'), import_int(p, 'age'), import_int(p, 'devTrait'),
            import_int(p, 'yearsPro'), import_int(p, 'capHit'), import_int(p, 'contractYearsLeft'),
            import_bool(p, 'isOnPracticeSquad'), import_bool(p, 'isOnIR'),
            import_bool(p, 'isActive'),
            case when v_payload.route = 'freeagents/roster' then true else import_bool(p, 'isFreeAgent') end,
            import_int(p, 'playerSchemeOvr'), import_int(p, 'experiencePoints'),
            import_int(p, 'skillPoints'), import_int(p, 'legacyScore'),
            import_int(p, 'injuryRating'), import_int(p, 'injuryType'), import_int(p, 'injuryLength'),
            import_int(p, 'speedRating'), import_int(p, 'accelRating'), import_int(p, 'agilityRating'),
            import_int(p, 'strengthRating'), import_int(p, 'awareRating'), import_int(p, 'staminaRating'),
            import_int(p, 'toughRating'),
            import_int(p, 'height'), import_int(p, 'weight'),
            import_int(p, 'birthYear'), import_int(p, 'birthMonth'), import_int(p, 'birthDay'),
            import_int(p, 'contractLength'), import_int(p, 'contractSalary'), import_int(p, 'contractBonus'),
            import_int(p, 'capReleasePenalty'), import_int(p, 'capReleaseNetSavings'),
            import_int(p, 'reSignStatus'),
            import_int(p, 'rookieYear'), import_int(p, 'draftRound'), import_int(p, 'draftPick')
        from jsonb_array_elements(v_payload.body -> 'rosterInfoList') p
        where jsonb_typeof(p) = 'object' and import_int(p, 'rosterId') is not null;

        get diagnostics v_rows = row_count;

    elsif v_payload.route = 'standings' then
        if jsonb_typeof(v_payload.body -> 'teamStandingInfoList') <> 'array' then
            raise exception using errcode = '22023', message = 'Standings payload has no teamStandingInfoList.';
        end if;

        delete from team_history where payload_id = p_payload_id;

        insert into team_history (
            payload_id, team_id, league_id, snapshot_id, received_at,
            team_name, division_name, conference_name,
            season, season_index, stage_index, week,
            wins, losses, ties, win_pct, rank, prev_rank, seed, playoff_status,
            streak_raw, streak, team_ovr,
            pts_for, pts_against, net_pts, turnover_diff,
            cap_room, cap_spent, cap_available
        )
        select distinct on (import_int(s, 'teamId'))
            p_payload_id, import_int(s, 'teamId'), v_league_id, v_payload.snapshot_id, v_payload.received_at,
            left(s ->> 'teamName', 60), left(s ->> 'divisionName', 60), left(s ->> 'conferenceName', 20),
            import_int(s, 'calendarYear'), import_int(s, 'seasonIndex'), import_int(s, 'stageIndex'),
            import_int(s, 'weekIndex') + 1,
            import_int(s, 'totalWins'), import_int(s, 'totalLosses'), import_int(s, 'totalTies'),
            case when jsonb_typeof(s -> 'winPct') = 'number' then (s ->> 'winPct')::numeric end,
            import_int(s, 'rank'), import_int(s, 'prevRank'), import_int(s, 'seed'),
            import_int(s, 'playoffStatus'),
            import_int(s, 'winLossStreak'), decode_streak(import_int(s, 'winLossStreak')::integer),
            import_int(s, 'teamOvr'),
            import_int(s, 'ptsFor'), import_int(s, 'ptsAgainst'), import_int(s, 'netPts'), import_int(s, 'tODiff'),
            import_int(s, 'capRoom'), import_int(s, 'capSpent'), import_int(s, 'capAvailable')
        from jsonb_array_elements(v_payload.body -> 'teamStandingInfoList') s
        where jsonb_typeof(s) = 'object' and import_int(s, 'teamId') is not null;

        get diagnostics v_rows = row_count;

    elsif v_payload.route = 'leagueteams' then
        v_rows := map_league_team_ids(p_payload_id);

    else
        return 0;   -- other routes are not part of history (game stats: not now)
    end if;

    update import_payloads
    set history_status = 'DONE', history_error = null, history_built_at = now()
    where id = p_payload_id;

    return v_rows;
end;
$$;

-- Exports whose raw bodies are still kept: fill the new column in place.
update public.player_history h
set draft_pick = r.pick
from (
    select distinct on (p.id, import_int(e, 'rosterId'))
        p.id as payload_id, import_int(e, 'rosterId') as roster_id, import_int(e, 'draftPick') as pick
    from public.import_payloads p
    cross join lateral jsonb_array_elements(
        case when jsonb_typeof(p.body -> 'rosterInfoList') = 'array' then p.body -> 'rosterInfoList' else '[]'::jsonb end) e
    where p.body is not null
      and (p.route ~ '^team/[0-9]+/roster$' or p.route = 'freeagents/roster')
      and jsonb_typeof(e) = 'object'
) r
where h.payload_id = r.payload_id
  and h.roster_id = r.roster_id;
