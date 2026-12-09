# PostgreSQL refactor inventory

This inventory was prepared from `feature/draft-shuffle-persistence` while planning the SQLite-to-Supabase migration. It is a scope map, not evidence that the migration is complete.

## Direct SQLite usage found

The scan below counts source lines containing direct `db.prepare`, `db.exec`, or `db.pragma` calls. A single line may contain multiple operations, and indirect helpers/callers are not included.

| Module | Source lines | Direct DB-call lines | Main responsibility |
|---|---:|---:|---|
| `server/db.ts` | 92 | 9 | SQLite initialization; user/token/XP/audit/achievement helpers |
| `server/routes.ts` | 644 | 63 | Authentication, profiles, player edits, friends, invites, leagues, watchlists, careers and tournaments |
| `server/auction.ts` | 1,357 | 5 | Room recovery/save, membership, room-code uniqueness, game records |
| `server/tournament.ts` | 235 | 4 | Match schema, match save/load and game records |
| `server/data.ts` | 287 | 2 | Player override/custom-player loading during rebuild |
| `server/ws.ts` | 53 | 1 | WebSocket visitor identity lookup |
| `server/index.ts` | 123 | 0 | Server startup; must await database readiness before routes/room recovery |
 
## First code slice added

- `server/postgres.ts` now contains a server-only Supabase client and asynchronous repository functions for user lookup, login lookup, token creation/deletion, visitor lookup/upsert/deletion, and a readiness probe.
- The client is lazy-created and reads only private `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` environment variables. It is not imported by client code.
- This adapter is deliberately **not wired into routes or WebSockets yet**. The running app still uses SQLite until every affected caller is converted and the PostgreSQL integration suite passes.
- Username login lookup escapes SQL pattern wildcard characters so usernames containing underscores are matched literally.

## Refactor constraints

1. **The change is cross-cutting.** The largest concentration is `routes.ts`, but replacing the driver in `db.ts` alone would leave synchronous calls in every other module.
2. **Startup is currently synchronous.** `db.ts` creates the SQLite database and schema at import time; `data.ts` calls `rebuild()` at module load; `tournament.ts` creates its table at module load; room recovery runs at route registration. PostgreSQL connection and schema readiness must become an explicit awaited startup phase.
3. **WebSocket identity is async-sensitive.** The connection handler currently resolves token and visitor identity synchronously. It must authenticate asynchronously before accepting room actions, and handle connection closure while lookup is pending.
4. **Room state is a consistency boundary.** Room state and membership writes must not be split across partially completed async operations. Recovery must finish before the app accepts traffic.
5. **HTTP handlers need deliberate conversion.** Route callbacks that currently call synchronous helpers must await them, including nested lookups and loops. Error responses and status codes must remain stable.
6. **SQLite SQL needs explicit rewrites.** Replace `?` placeholders, `INSERT OR IGNORE`, and `INSERT OR REPLACE`; use `RETURNING id` for generated IDs. Preserve case-insensitive username uniqueness, conflict behavior and foreign-key semantics.
7. **Transactions are required** for registration plus token/visitor creation, room-state plus membership changes, and tournament/game-record writes.

## Recommended implementation order

1. Add a server-only PostgreSQL pool module and an awaited startup health/schema check. Keep the old SQLite implementation isolated until the replacement is ready; do not add a production fallback.
2. Port `db.ts` helpers and define async return types. Add unit/integration coverage for user lookup, password login, token issuance, visitor identity and achievements.
3. Port `data.ts` loading and make player rebuild explicitly async before serving player endpoints.
4. Port `tournament.ts` and its generated-ID paths.
5. Port `auction.ts` room recovery, state writes, membership and game records; test reconnect and concurrent writes.
6. Port `routes.ts` in logical groups (auth/profile, players, social, watchlist/career/tournament APIs), awaiting every operation.
7. Port WebSocket authentication and startup sequencing.
8. Remove `better-sqlite3` only after repository-wide search confirms no imports/calls remain; run the PostgreSQL integration suite before deployment.

## Verification gate

Do not merge or deploy until CI verifies all of the following against PostgreSQL: fresh registration, login after server restart, token and visitor identity, profile updates, friends/invites, achievements/watchlist, room create/join/reconnect, auction save/recovery, tournament save/recovery, and concurrent writes. Existing SQLite data must be exported/imported and row-count checked separately; schema creation alone does not migrate user accounts.

## Room persistence slice added

- `server/room-data.ts` defines a database-independent room snapshot format, validates recovered JSON, marks all restored members offline, and isolates malformed rows so one bad room cannot block the rest.
- `server/postgres.ts` now exposes `postgresRoomRepository` with room-code existence checks, active-room reads, full-state upserts, and idempotent membership writes. It also exposes a game-record insert operation for tournament history.
- `tests/room-data.mjs` covers room metadata serialization, non-mutating saves, recovery/offline semantics, malformed-row isolation, private/public metadata, and the async repository contract.
- These are tested migration seams only. `auction.ts` and `tournament.ts` still use SQLite synchronously; do not enable the PostgreSQL repository in production until their callers, recovery startup, and transaction boundaries are converted.

- `restorePostgresRoomStates()` now composes the PostgreSQL active-room query with the tested JSON validation/recovery helper and returns valid snapshots plus per-room errors. It remains an explicit entry point; startup does not call it until the auction engine recovery path is migrated.
- `loadRoomsFromRepository()` now injects the same async repository into each recovered `Room`: subsequent snapshots and membership inserts use PostgreSQL instead of falling back to SQLite. Writes are serialized per room using immutable state snapshots, preventing slow older saves from overwriting newer state; failed writes are logged without poisoning later saves. Repository-backed joins now await the normalized membership write before queuing the embedded room snapshot. If the membership insert fails, the snapshot is not advanced; the queue remains usable for later operations. Tests cover ordering, immutable snapshots, failure propagation, and queue recovery.
- Added `createRoomFromRepository()` as an async creation path: it checks durable room-code uniqueness, writes the room snapshot first, and only then inserts the host membership (preserving the foreign-key dependency). Initial persistence now propagates failures and does not publish a room in memory if either durable write fails. The existing synchronous route still calls SQLite-backed `createRoom()`; HTTP integration and startup cutover remain pending. Tests cover both write ordering and the no-membership-on-snapshot-failure case.

- Added a tested async tournament-match repository contract and a PostgreSQL adapter using the existing `matches(code, season, n)` composite key. The simulated tournament engine still uses synchronous SQLite for writes and reads; the adapter is groundwork only and is not wired into match simulation yet.
- Added `server/tournament-records.ts` to build season-record rows from match innings using the existing IPL/ODI/Test thresholds, plus a tested async batch-append contract and a PostgreSQL batch-insert adapter for `game_records`. The existing SQLite tournament engine now uses this shared tested builder and persists each match snapshot plus its generated season-record rows inside one SQLite transaction, preventing a saved match from being left without its corresponding records if a write fails. Match application is also guarded by a rollback helper: if the SQLite transaction fails, the in-memory season state is restored rather than advancing ahead of persisted match data. The PostgreSQL adapter remains groundwork only and is not active at runtime.


## IPL player rating methodology
- Added `server/ipl-career-rating.ts`; IPL player ratings are now recalculated from cumulative career batting and bowling totals across all recorded IPL seasons, rather than trusting a recent-form or precomputed overall field.
- Batting scores use career strike rate and average with a league-baseline prior; bowling scores use career economy and bowling strike rate with the same small-sample protection. Role determines the overall blend, and career match volume adds only a capped experience adjustment.
- The `form` field is not used in the career score. Players without IPL career statistics keep their existing fallback ratings; international formats continue using their format-specific ratings.
- Added regression tests proving recent-form values do not change the career rating, plus role, sample-size and no-IPL-data coverage.

### Async tournament execution adapter (December 7, 2026)
- `playNextWithRepository` provides an awaitable tournament simulation path for an injected match repository. It applies the simulated result, awaits atomic match-plus-record persistence, and advances the season only after the save succeeds.
- `withTournamentStateRollbackAsync` restores the season snapshot when the durable write rejects; regression tests cover both rollback and successful completion.
- Tournament match recovery now validates the persisted row identity (room code, season and match number), parses JSON defensively, rejects malformed snapshots, and verifies that a repository read returns the exact requested key. Regression tests cover malformed rows and cross-key response rejection.
- Extracted the atomic Supabase RPC writer behind an injected client interface and added tests for the exact RPC name/arguments and error propagation. `postgres.ts` now uses this shared writer, so the tested adapter is the one used by the PostgreSQL repository.
- Added `supabase/migrations/20261209230000_atomic_tournament_match_records.sql` to define the `save_tournament_match_and_records` RPC. It persists a match snapshot and derived `game_records` rows in one PostgreSQL transaction. Advisory transaction locking serializes same-key concurrent retries; identical retries are idempotent, and a different payload for an already-used match key is rejected because `game_records` does not store a match number. Execution is revoked from `public`, `anon`, and `authenticated`, and granted only to `service_role`.
- `tests/postgres-tournament-migration.mjs` statically checks the migration's atomic-write, retry, locking, validation and permission contract and is wired into `npm test`. A direct transactional SQL smoke test against the connected Supabase project verified one match/one record insertion, idempotent repeat behavior, rejection of conflicting payloads, rollback on invalid records, and role permissions; the smoke-test transaction was rolled back. The migration itself has **not** been applied to the live project.
- This is an integration seam, not the production cutover: current HTTP routes and tournament callers still use the synchronous SQLite engine. Do not activate PostgreSQL as the default until startup, routes, WebSocket, room, player, and tournament read/write flows are migrated and end-to-end tested.
