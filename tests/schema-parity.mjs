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

const names = (source, pattern) =>
  [...source.matchAll(pattern)].map((match) => match[1].toLowerCase());

const sqliteTables = new Set(names(sqliteSources, /CREATE TABLE IF NOT EXISTS\\s+(\\w+)/gi));
const postgresTables = new Set(names(postgresSchema, /CREATE TABLE\\s+(\\w+)/gi));

assert.ok(sqliteTables.size > 0, "SQLite schema inventory must not be empty");
assert.ok(postgresTables.size > 0, "PostgreSQL schema inventory must not be empty");

const missingInPostgres = [...sqliteTables].filter((table) => !postgresTables.has(table));
const missingInSqlite = [...postgresTables].filter((table) => !sqliteTables.has(table));

assert.deepEqual(missingInPostgres, [], "every SQLite application table must exist in PostgreSQL");
assert.deepEqual(missingInSqlite, [], "PostgreSQL must not contain untracked application tables");

console.log(`Database schema parity passed: ${sqliteTables.size} tables.`);
