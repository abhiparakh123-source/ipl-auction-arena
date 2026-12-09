-- The backend-only service role is the only database role allowed to access application data.
GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO service_role;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO service_role;

-- Atomically persist one simulated tournament match and all records derived from it.
-- Supabase's PostgREST call to this function runs as one PostgreSQL transaction.
CREATE OR REPLACE FUNCTION public.save_tournament_match_and_records(
  p_code text,
  p_season integer,
  p_n integer,
  p_data text,
  p_records jsonb
) RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  existing_data text;
BEGIN
  IF p_code IS NULL OR p_code = '' OR p_season < 1 OR p_n < 1 THEN
    RAISE EXCEPTION 'Invalid tournament match identity';
  END IF;
  IF jsonb_typeof(p_records) <> 'array' THEN
    RAISE EXCEPTION 'Tournament records must be a JSON array';
  END IF;

  -- An exact retry is a no-op. A different payload for the same match identity
  -- is rejected because the record table intentionally has no match-number key.
  INSERT INTO public.matches (code, season, n, data)
  VALUES (p_code, p_season, p_n, p_data)
  ON CONFLICT (code, season, n) DO NOTHING;

  IF NOT FOUND THEN
    SELECT data INTO existing_data
    FROM public.matches
    WHERE code = p_code AND season = p_season AND n = p_n
    FOR UPDATE;
    IF existing_data IS DISTINCT FROM p_data THEN
      RAISE EXCEPTION 'Tournament match already exists with different data';
    END IF;
    RETURN;
  END IF;

  INSERT INTO public.game_records (code, season, kind, value, pid, team, owner, label, ts)
  SELECT r.code, r.season, r.kind, r.value, r.pid, r.team, r.owner, r.label, r.ts
  FROM jsonb_to_recordset(p_records) AS r(
    code text, season integer, kind text, value double precision,
    pid text, team text, owner text, label text, ts bigint
  );
END;
$$;

REVOKE ALL ON FUNCTION public.save_tournament_match_and_records(text, integer, integer, text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.save_tournament_match_and_records(text, integer, integer, text, jsonb) TO service_role;
