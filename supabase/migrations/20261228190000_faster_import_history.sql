-- Madden League Trade Calculator
-- Fix on Web Release v5.2: large free-agent lists can be stored again.
-- Rulesets, valuation, trades and pick ownership are unchanged.
--
-- Building player history reads about 40 fields per player through import_int
-- and import_bool. Both had their own search_path setting, which stops Postgres
-- from inlining them, so every field was a separate function call that also
-- changed a setting. In the offseason the free-agent list grew past what fits in
-- the API's 8-second limit: the request failed, nothing was stored, and
-- Snallabot stopped before sending the rest of the export.
--
-- * The same two functions without the setting. They return the same values, and
--   Postgres can now inline them. They use only built-in operators, which
--   Postgres always looks up in pg_catalog first, and they aren't security
--   definer, so they don't need a fixed search_path.
-- * The receiver may run for up to 30 seconds, as a margin.

create or replace function public.import_int(p jsonb, k text)
returns bigint
language sql
immutable
as $$
    select case when jsonb_typeof(p -> k) = 'number' and (p ->> k) ~ '^-?[0-9]+$'
                then (p ->> k)::bigint end;
$$;

create or replace function public.import_bool(p jsonb, k text)
returns boolean
language sql
immutable
as $$
    select case when jsonb_typeof(p -> k) = 'boolean' then (p ->> k)::boolean end;
$$;

alter function public.record_snallabot_payload(text, text, bigint, text, jsonb, text, integer)
    set statement_timeout = '30s';
