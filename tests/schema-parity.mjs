import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const sqliteSources = [
  readFileSync(new URL("../server/db.ts", import.meta.url), "utf8"),
  readFileSync(new URL("../server/tournament.ts", import.meta.url), "utf8"),
].join("\n");
const postgresSchema = readFileSync(
  new URL("../supabase/migrations/20261121061209_initial_ipl_arena_schema.sql", import.meta.url),
  "utf8",
);

function tableDefinitions(source, pattern) {
  const tables = new Map();
  for (const match of source.matchAll(pattern)) {
    const name = match[1].toLowerCase();
    let i = match.index + match[0].length;
    const start = i;
    let depth = 1;
    let quote = null;
    while (i < source.length && depth > 0) {
      const ch = source[i];
      if (quote) {
        if (ch === quote && source[i - 1] !== "\\") quote = null;
      } else if (ch === "'" || ch === '"' || ch === "\`") {
        quote = ch;
      } else if (ch === "(") depth++;
      else if (ch === ")") depth--;
      i++;
    }
    assert.equal(depth, 0, "unclosed CREATE TABLE definition for " + name);
    const body = source.slice(start, i - 1);
    const parts = [];
    let partStart = 0;
    depth = 0;
    quote = null;
    for (let j = 0; j < body.length; j++) {
      const ch = body[j];
      if (quote) {
        if (ch === quote && body[j - 1] !== "\\") quote = null;
      } else if (ch === "'" || ch === '"' || ch === "\`") quote = ch;
      else if (ch === "(") depth++;
      else if (ch === ")") depth--;
      else if (ch === "," && depth === 0) {
        parts.push(body.slice(partStart, j));
        partStart = j + 1;
      }
    }
    parts.push(body.slice(partStart));
    const columns = parts.map((part) => part.trim()).filter(Boolean)
      .filter((part) => !/^(PRIMARY|UNIQUE|CONSTRAINT|FOREIGN|CHECK)\b/i.test(part))
      .map((part) => part.match(/^(?:"([^"]+)"|(\`[^\`]+\`)|(\w+))/)?.slice(1).find(Boolean)?.toLowerCase());
    tables.set(name, columns.filter(Boolean));
  }
  return tables;
}

const sqliteTables = tableDefinitions(sqliteSources, /CREATE TABLE IF NOT EXISTS\s+(\w+)\s*\(/gi);
const postgresTables = tableDefinitions(postgresSchema, /CREATE TABLE\s+(\w+)\s*\(/gi);

assert.ok(sqliteTables.size > 0, "SQLite schema inventory must not be empty");
assert.ok(postgresTables.size > 0, "PostgreSQL schema inventory must not be empty");

const missingInPostgres = [...sqliteTables.keys()].filter((table) => !postgresTables.has(table));
const missingInSqlite = [...postgresTables.keys()].filter((table) => !sqliteTables.has(table));
assert.deepEqual(missingInPostgres, [], "every SQLite application table must exist in PostgreSQL");
assert.deepEqual(missingInSqlite, [], "PostgreSQL must not contain untracked application tables");

for (const [table, sqliteColumns] of sqliteTables) {
  const postgresColumns = postgresTables.get(table) || [];
  assert.deepEqual(
    postgresColumns,
    sqliteColumns,
    "column mismatch for " + table + ": SQLite [" + sqliteColumns.join(", ") + "], PostgreSQL [" + postgresColumns.join(", ") + "]",
  );
}

// Every application table is private to the server-side backend. Keep RLS on
// every table and prevent accidental browser-role grants in future migrations.
const rlsTables = new Set(
  [...postgresSchema.matchAll(/ALTER TABLE (\\w+) ENABLE ROW LEVEL SECURITY\\s*;/gi)]
    .map((match) => match[1].toLowerCase()),
);
assert.deepEqual(
  [...rlsTables].sort(),
  [...postgresTables.keys()].sort(),
  "every PostgreSQL application table must have row-level security enabled",
);
assert.doesNotMatch(
  postgresSchema,
  /GRANT\\s+[^;]+\\s+TO\\s+(?:anon|authenticated)\\b/i,
  "the browser-facing Supabase roles must not receive direct table privileges",
);
assert.match(
  postgresSchema,
  /CREATE UNIQUE INDEX users_username_lower_uq ON users \\(lower\\(username\\)\\)/i,
  "usernames must remain unique regardless of letter case",
);
assert.match(
  postgresSchema,
  /CREATE UNIQUE INDEX leagues_code_uq ON leagues\\(code\\) WHERE code IS NOT NULL/i,
  "league invite codes must remain unique",
);

console.log("Database schema parity passed: " + sqliteTables.size + " tables, all columns, RLS, and private-role access.");
