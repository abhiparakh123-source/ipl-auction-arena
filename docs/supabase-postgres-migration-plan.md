# SQLite to Supabase PostgreSQL migration plan

## Current architecture

The production server is still backed by `better-sqlite3`. Its database API is synchronous and is used throughout the backend, so changing only a connection string or driver is not a safe migration.

Affected modules include:

- `server/db.ts`: schema bootstrap and shared user, token, XP, audit and achievement helpers.
- `server/routes.ts`: authentication and most HTTP API persistence (dozens of prepared statements).
- `server/auction.ts`: room state and auction persistence.
- `server/tournament.ts`: match and game-record persistence.
- `server/data.ts`: player overrides and custom-player reads.
- `server/ws.ts`: visitor and WebSocket identity lookups.
- `server/index.ts`: startup ordering and readiness.

## Current migration status

- The Supabase schema exists in `supabase/migrations/20261121061209_initial_ipl_arena_schema.sql`.
- `server/postgres.ts` is an isolated, server-only identity repository. It currently supports user lookup/creation, guest upgrade, token and visitor persistence, and a readiness check.
- These helpers are **not yet wired into HTTP routes or WebSocket authentication**.
- The rest of the application still reads and writes SQLite. No existing SQLite records have been migrated.
- CI for commit `cbccbe4ced8d8f2d30fdb25ecec70794d43a9ba8` completed successfully for the TypeScript check and production build. This does not constitute a PostgreSQL integration test.

## Connection configuration — do not mix connection models

The current adapter uses the Supabase JavaScript client and expects these **private server-side Render environment variables**:

- `SUPABASE_URL`: the Supabase project URL.
- `SUPABASE_SERVICE_ROLE_KEY`: the service-role secret for server-side use only.

It does **not** currently read `DATABASE_URL`. Do not configure a made-up or public/anon key under either name. Never put the service-role key in client variables, source control, logs, or chat. If the implementation is later changed to a direct PostgreSQL driver, document and test its pooler URL and variable separately before deployment.

## Migration sequence

1. Keep the current server-only Supabase client private; verify required environment values and database connectivity at startup before switching production traffic.
2. Convert shared database helpers to asynchronous functions and define explicit row types. Remove runtime dependencies on SQLite from the shared persistence layer.
3. Convert all callers in routes, auction, tournaments, data loading and WebSockets. Await every database operation; preserve existing response shapes and authorization checks.
4. Translate SQLite-specific SQL deliberately:
   - `?` placeholders to the target client's parameterized query API.
   - `INSERT OR IGNORE` to `ON CONFLICT DO NOTHING` or the equivalent Supabase upsert/insert behavior.
   - `INSERT OR REPLACE` to explicit conflict-update behavior.
   - `lastInsertRowid` assumptions to PostgreSQL `RETURNING id` or the equivalent selected insert result.
   - SQLite integer booleans and JSON text to the existing PostgreSQL schema's compatible representations.
5. Add transaction boundaries for multi-step writes (registration/token creation, room membership/state, auction completion and tournament records). Use database-side functions/RPC where a transaction must span multiple Supabase API operations.
6. Add startup checks that fail clearly when the configured Supabase connection is missing or unreachable. Do not silently fall back to an ephemeral SQLite database in production.
7. Add automated tests against a disposable PostgreSQL/Supabase test project, then verify registration, login, refresh, logout, visitor identity, room create/join/reconnect, auction save/reload, tournament save/reload and concurrent writes.
8. Export and import existing user and game data with a verified row-count/reconciliation report before switching production. Keep the old SQLite file as a backup until migration and verification are complete.
9. Only after all tests and data reconciliation pass, configure the private Render environment variables, deploy deliberately, and verify production behavior.

## Safety constraints

- The Supabase schema and RLS setup are database preparation only; they do not mean the application has migrated.
- Never expose `SUPABASE_SERVICE_ROLE_KEY`, database passwords, or other server secrets to the browser.
- Do not merge or deploy an incomplete migration.
- Do not claim existing SQLite data has been migrated until a verified export/import and row-count check has been completed.
- Do not remove SQLite fallback or startup behavior until all backend callers have been converted and tested.

## Acceptance checklist

- [ ] No production code imports `better-sqlite3`.
- [ ] No SQLite-only SQL remains in server modules.
- [ ] Every database operation is awaited and errors are handled.
- [ ] Startup fails clearly if persistent storage is unavailable; no silent ephemeral fallback.
- [ ] Registration persists across process restart.
- [ ] Login and existing sessions work after refresh/restart.
- [ ] User profile, friends, achievements and watchlist persist.
- [ ] Rooms, memberships and auction state persist and reconnect correctly.
- [ ] Tournament matches and game records persist.
- [ ] Existing SQLite data is imported and reconciled.
- [ ] Concurrent requests do not lose updates or create duplicate records.
- [ ] CI and PostgreSQL integration tests pass.
- [ ] Render deployment is verified against Supabase PostgreSQL.
