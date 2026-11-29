-- V5 Phase 8: inputs for the v5.0 candidate engine's worked-example tests.
-- Run in the Supabase SQL editor (Explorer). Replace <LEAGUE NAME> with the
-- league name (kept out of this repo). Read only: changes nothing.
-- Result: one row, one cell (fixtures_json). Copy the cell and send it back.
--
-- For trades #12, #15, #16, #18 and #19: both packages as submitted, the
-- teams' Human/CPU control, the posture stored with the trade, and for each
-- linked player the export values (injury rating, years pro, cap hit, years
-- left) at the trade's export and in the newest export.
select json_agg(t order by t.trade_number) as fixtures_json
from (
    select
        tr.trade_number,
        tr.accepted_at,
        tr.verdict,
        tr.user_adjusted_value,
        tr.cpu_adjusted_value,
        st.abbreviation as submitting_team,
        st.controlled_by as submitting_control,
        ot.abbreviation as other_team,
        ot.controlled_by as other_control,
        tr.user_team_assets,
        tr.cpu_team_assets,
        tr.posture,
        (select json_agg(json_build_object(
                    'side', a.side,
                    'position_in_side', a.position_in_side,
                    'name', a.name,
                    'match_status', k.match_status,
                    'at_trade', (select json_build_object(
                                    'pos', h.position, 'ovr', h.ovr, 'age', h.age,
                                    'years_pro', h.years_pro, 'cap_hit_m', round(h.cap_hit / 100.0, 2),
                                    'years_left', h.contract_years_left, 'injury_rating', h.injury_rating)
                                 from public.player_history h
                                 where h.league_id = tr.league_id and h.roster_id = k.roster_id
                                   and h.received_at <= tr.accepted_at
                                 order by h.received_at desc limit 1),
                    'newest', (select json_build_object(
                                    'pos', h.position, 'ovr', h.ovr, 'age', h.age,
                                    'years_pro', h.years_pro, 'cap_hit_m', round(h.cap_hit / 100.0, 2),
                                    'years_left', h.contract_years_left, 'injury_rating', h.injury_rating)
                               from public.player_history h
                               where h.league_id = tr.league_id and h.roster_id = k.roster_id
                               order by h.received_at desc limit 1))
                order by a.side, a.position_in_side)
           from public.trade_assets a
           left join public.trade_ledger_links k
             on k.trade_id = a.trade_id and k.revision = a.revision
            and k.side = a.side and k.position_in_side = a.position_in_side
          where a.trade_id = tr.id and a.revision = tr.current_revision
            and a.asset_type = 'Player') as players
    from public.trades tr
    join public.leagues l on l.id = tr.league_id
    left join public.league_teams st on st.league_id = tr.league_id and st.id = tr.submitting_team_id
    left join public.league_teams ot on ot.league_id = tr.league_id and ot.id = tr.other_team_id
    where l.name_key = lower('<LEAGUE NAME>')
      and tr.deleted_at is null
      and tr.trade_number in (12, 15, 16, 18, 19)
) t;
