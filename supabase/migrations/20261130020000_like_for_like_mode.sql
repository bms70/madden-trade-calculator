-- Madden League Trade Calculator
-- Fix: allow the Ruleset v5.0 like-for-like swap path in stored trades.
--
-- Ruleset v5.0 judges a like-for-like swap (the two best players play the
-- same position and are within 5% of each other) on the even path and labels
-- it LIKE_FOR_LIKE_SWAP. The trades table (and accept-trade) only allowed the
-- four Ruleset v4.4 paths, so such a trade couldn't be submitted or saved as
-- a correction. No values, verdicts or stored trades change.

alter table public.trades
    drop constraint trades_evaluation_mode_allowed,
    add constraint trades_evaluation_mode_allowed check (
        evaluation_mode in (
            'DRAFT_ONLY',
            'POSITIVE_PLAYER_TIE',
            'NO_ELIGIBLE_PLAYER',
            'DIRECTIONAL',
            'LIKE_FOR_LIKE_SWAP'
        )
    );
