import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const migration = readFileSync(
  new URL("../supabase/migrations/20261209230000_atomic_tournament_match_records.sql", import.meta.url),
  "utf8",
);

assert.match(migration, /create\s+or\s+replace\s+function\s+public\.save_tournament_match_and_records/i);
assert.match(migration, /language\s+plpgsql/i);
assert.match(migration, /security\s+invoker/i);
assert.match(migration, /set\s+search_path\s*=\s*''/i);
assert.match(migration, /pg_advisory_xact_lock/i, "concurrent retries for one match key must serialize");
assert.match(migration, /select\s+data\s+into\s+existing_data[\s\S]*?for\s+update/i);
assert.match(migration, /existing_data\s+is\s+distinct\s+from\s+p_data/i, "conflicting match retries must fail");
assert.match(migration, /if\s+found\s+then[\s\S]*?return;/i, "identical retries must not duplicate season records");
assert.match(migration, /insert\s+into\s+public\.matches/i);
assert.match(migration, /insert\s+into\s+public\.game_records/i);
assert.match(migration, /jsonb_to_recordset/i);
assert.match(migration, /revoke\s+all\s+on\s+function[\s\S]*?from\s+public,\s*anon,\s*authenticated/i);
assert.match(migration, /grant\s+execute\s+on\s+function[\s\S]*?to\s+service_role/i);

console.log("Atomic tournament migration contract passed.");
