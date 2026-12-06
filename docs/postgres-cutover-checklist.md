# PostgreSQL cutover checklist

This checklist is based on an audit of the current `feature/draft-shuffle-persistence` branch. It is a migration gate, not a claim that the cutover is complete.

## Current architecture (verified)

- The runtime database is still `better-sqlite3` in `server/db.ts`.
- `server/postgres.ts` contains an initial asynchronous Supabase identity repository, but no HTTP or WebSocket handler uses it yet.
- `server/routes.ts` contains 39 calls to the synchronous `auth(req)` / `need(req, res)` helpers and direct SQLite statements for authentication, profiles, player customization, scenarios, records, friends, invites, achievements, leagues, watchlists, careers, and custom tournaments.
- Other direct SQLite dependencies remain in `server/auction.ts` (room recovery/persistence, membership, and records), `server/tournament.ts` (matches and records), `server/data.ts` (player overrides and custom players), and `server/ws.ts` (visitor authentication).
- `server/index.ts` / startup must not begin serving requests until durable storage has been verified and room recovery has completed.
- The Supabase schema migration defines the same 18 application tables as the SQLite application schema. Schema parity alone does not prove equivalent query behavior or transactional semantics.

## Cutover sequence

### 0. Preserve the current safe baseline

- [x] Keep the work on `feature/draft-shuffle-persistence`; do not merge or deploy the incomplete persistence migration.
- [x] Keep the existing shuffle/draft CI checks.
- [x] Verify Supabase tables, RLS, and browser-role isolation separately from application cutover.
- [ ] Decide and document a backup/export path for any SQLite data that may still exist on a running instance.

### 1. Build a complete asynchronous persistence layer

- [ ] Define typed repository methods for every table and query currently accessed through `db.prepare` / `db.exec`.
- [ ] Preserve SQLite semantics deliberately: case-insensitive usernames, `INSERT OR REPLACE`, `INSERT OR IGNORE`, generated integer IDs, ordering, limits, and nullable values.
- [ ] Use database transactions for multi-row operations (friend requests/acceptance, room state plus membership, tournament match plus records, and any other coupled writes).
- [ ] Add integration tests against PostgreSQL for each repository method, including uniqueness conflicts, missing rows, concurrent writes, and rollback behavior.

### 2. Migrate identity and authentication as one slice

- [ ] Convert `auth`, `need`, and `remember` to asynchronous repository calls.
- [ ] Convert all 39 route call sites to await authentication consistently; do not mix synchronous and asynchronous identity paths.
- [ ] Convert guest creation, registration, guest upgrade, login, logout, token issue/revocation, profile/settings updates, and visitor mapping.
- [ ] Convert WebSocket token and visitor resolution in `server/ws.ts` before enabling PostgreSQL-backed HTTP authentication.
- [ ] Test refresh, browser restart, guest upgrade, logout, expired/unknown token, and reconnecting WebSocket behavior.

### 3. Migrate application data and multiplayer state

- [ ] Move player overrides and custom players; reload player data only after repository reads complete.
- [ ] Move room lookup, creation, save/recovery, membership, and game records together in `server/auction.ts`.
- [ ] Move match storage and tournament/game-record writes in `server/tournament.ts`.
- [ ] Move the remaining route-owned features: scenarios, records, friends, invites, achievements, leagues, watchlist, careers, and custom tournaments.
- [ ] Verify room state consistency across multiple server instances and process restarts.

### 4. Startup, deployment, and data safety

- [ ] Make startup await PostgreSQL connectivity and schema/version checks before accepting HTTP or WebSocket traffic.
- [ ] Add a documented, repeatable SQLite-to-PostgreSQL export/import procedure with row counts and integrity checks; do not silently discard existing data.
- [ ] Configure `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` as private Render environment variables; never commit credentials or expose the service-role key to browser code.
- [ ] Remove production dependence on local SQLite only after all runtime call sites are migrated and verified.
- [ ] Deploy to a non-production/staging service first, then test registration, login, refresh, data edits, auction restart, and multiplayer reconnect.
- [ ] Merge and deploy only after all checks below pass.

## Release gate

A persistence release is **not ready** until all are true:

1. No production request, WebSocket, room, tournament, or data-loading path relies on local SQLite.
2. PostgreSQL integration tests and existing type-check, unit-test, and production-build jobs pass.
3. Existing data has been backed up and, where required, imported with verified row counts.
4. Render has the required private environment variables and startup health checks pass.
5. End-to-end tests confirm accounts and saved data survive refreshes, server restarts, and a new deployment.

## Current status

- Draft modes and per-game player shuffling are implemented on this feature branch.
- Supabase schema and browser-role access hardening have been validated.
- PostgreSQL identity helpers are preparatory only; they are not wired into the running app.
- Persistent account storage, full application-data migration, and end-to-end persistence verification remain incomplete.
