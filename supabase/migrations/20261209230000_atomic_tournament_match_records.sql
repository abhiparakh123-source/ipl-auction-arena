-- Persist a tournament match and its derived season records atomically.
-- Retries with the same match payload are idempotent; conflicting payloads are rejected.
-- The function is invoker-security and callable only by the server-side service role.
create or replace function public.save_tournament_match_and_records(
  p_code text,
  p_season integer,
  p_n integer,
  p_data text,
  p_records jsonb
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  existing_data text;
begin
  if p_code is null or length(p_code) = 0
     or p_season is null or p_season < 1
     or p_n is null or p_n < 1
     or p_data is null then
    raise exception 'Invalid tournament match identity or payload';
  end if;

  if p_records is not null and jsonb_typeof(p_records) <> 'array' then
    raise exception 'Tournament records payload must be a JSON array';
  end if;

  -- Serialize concurrent attempts for this match key before checking for a prior save.
  perform pg_advisory_xact_lock(hashtextextended(p_code || ':' || p_season::text || ':' || p_n::text, 0));

  select data into existing_data
  from public.matches
  where code = p_code and season = p_season and n = p_n
  for update;

  if found then
    if existing_data is distinct from p_data then
      raise exception 'Conflicting payload for an already-persisted tournament match';
    end if;
    -- The match and its records were committed together on the first successful call.
    return;
  end if;

  insert into public.matches (code, season, n, data)
  values (p_code, p_season, p_n, p_data);

  insert into public.game_records
    (code, season, kind, value, pid, team, owner, label, ts)
  select
    p_code,
    p_season,
    r.kind,
    r.value,
    r.pid,
    r.team,
    r.owner,
    r.label,
    coalesce(r.ts, (extract(epoch from clock_timestamp()) * 1000)::bigint)
  from jsonb_to_recordset(coalesce(p_records, '[]'::jsonb)) as r(
    code text,
    season integer,
    kind text,
    value double precision,
    pid text,
    team text,
    owner text,
    label text,
    ts bigint
  );
end;
$$;

revoke all on function public.save_tournament_match_and_records(text, integer, integer, text, jsonb)
  from public, anon, authenticated;
grant execute on function public.save_tournament_match_and_records(text, integer, integer, text, jsonb)
  to service_role;
