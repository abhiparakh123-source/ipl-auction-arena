/**
 * Server-only PostgreSQL identity repository.
 *
 * This is the first isolated slice of the SQLite -> Supabase migration.
 * It is intentionally not wired into HTTP/WebSocket handlers yet: callers
 * must be converted to async together before this repository becomes active.
 *
 * Required private server environment:
 *   SUPABASE_URL
 *   SUPABASE_SERVICE_ROLE_KEY
 *
 * Never import this module from client code or expose either value to a browser.
 */
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import crypto from "node:crypto";
import type { UserRow } from "./db";
import { createRoomPersistenceRepository, restoreRoomStorageRows, toRoomStorageRow, type RoomStorageState } from "./room-data";
import { createTournamentMatchRepository } from "./tournament-data";
import { createTournamentGameRecordRepository, type TournamentGameRecord } from "./tournament-records";
import { canModifyPlayerOwnedBy } from "./player-ownership";
import { createPlayerRowsRepository } from "./player-data";

export type PostgresLoginUser = UserRow & { pass: string; salt: string };

let client: SupabaseClient | undefined;

function getClient(): SupabaseClient {
  if (client) return client;
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    throw new Error("Supabase persistence is not configured: set private SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY environment variables.");
  }
  client = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  return client;
}

function fail(operation: string, error: { message: string; code?: string } | null) {
  if (error) throw new Error(`Supabase ${operation} failed (${error.code || "unknown"}): ${error.message}`);
}

export async function getPostgresUser(id: string): Promise<UserRow | undefined> {
  const { data, error } = await getClient().from("users")
    .select("id,username,avatar,bio,privacy,xp,settings,guest,created")
    .eq("id", id).maybeSingle();
  fail("user lookup", error);
  return (data || undefined) as UserRow | undefined;
}

/** Create a durable account record. A unique-index conflict is surfaced to the route as code 23505. */
export async function createPostgresUser(input: {
  id: string;
  username: string;
  password: string;
  guest?: boolean;
}): Promise<UserRow> {
  const salt = crypto.randomBytes(8).toString("base64url");
  const pass = crypto.scryptSync(input.password, salt, 32).toString("hex");
  const row = {
    id: input.id,
    username: input.username,
    pass,
    salt,
    created: Date.now(),
    guest: input.guest ? 1 : 0,
  };
  const { data, error } = await getClient().from("users")
    .insert(row)
    .select("id,username,avatar,bio,privacy,xp,settings,guest,created")
    .single();
  fail("user creation", error);
  if (!data) throw new Error("Supabase user creation returned no row.");
  return data as UserRow;
}

/** Convert an existing guest identity into a password-protected account. */
export async function upgradePostgresGuest(
  id: string,
  username: string,
  password: string,
): Promise<UserRow | undefined> {
  const salt = crypto.randomBytes(8).toString("base64url");
  const pass = crypto.scryptSync(password, salt, 32).toString("hex");
  const { data, error } = await getClient().from("users")
    .update({ username, pass, salt, guest: 0 })
    .eq("id", id)
    .eq("guest", 1)
    .select("id,username,avatar,bio,privacy,xp,settings,guest,created")
    .maybeSingle();
  fail("guest account upgrade", error);
  return (data || undefined) as UserRow | undefined;
}

/** Verify a stored scrypt hash without leaking timing information. */
export function verifyPostgresPassword(password: string, user: Pick<PostgresLoginUser, "pass" | "salt">): boolean {
  // Stored hashes are exactly 32 bytes encoded as 64 hexadecimal characters.
  // Validate before deriving/comparing so corrupt rows fail closed.
  if (!password || !user.salt || !/^[a-f0-9]{64}$/i.test(user.pass)) return false;
  try {
    const actual = crypto.scryptSync(password, user.salt, 32);
    const expected = Buffer.from(user.pass, "hex");
    return crypto.timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

/** Update only profile fields accepted by PATCH /api/me. */
export async function updatePostgresUserProfile(
  id: string,
  patch: {
    bio?: string | null;
    avatar?: string | null;
    privacy?: string;
    settings?: string;
  },
): Promise<UserRow | undefined> {
  const update: Record<string, string | null> = {};
  if (patch.bio !== undefined) update.bio = patch.bio;
  if (patch.avatar !== undefined) update.avatar = patch.avatar;
  if (patch.privacy !== undefined) update.privacy = patch.privacy;
  if (patch.settings !== undefined) update.settings = patch.settings;
  if (!Object.keys(update).length) return getPostgresUser(id);
  const { data, error } = await getClient().from("users")
    .update(update)
    .eq("id", id)
    .select("id,username,avatar,bio,privacy,xp,settings,guest,created")
    .maybeSingle();
  fail("profile update", error);
  return (data || undefined) as UserRow | undefined;
}

export async function getPostgresLoginUser(username: string): Promise<PostgresLoginUser | undefined> {
  // The database has a unique index on lower(username); use ilike for the
  // same case-insensitive username semantics as the former SQLite column.
  const { data, error } = await getClient().from("users")
    .select("id,username,pass,salt,created,avatar,bio,privacy,xp,settings,guest")
    .ilike("username", username.replace(/[\\%_]/g, "\\$&")).eq("guest", 0).maybeSingle();
  fail("login lookup", error);
  return (data || undefined) as PostgresLoginUser | undefined;
}

export async function getPostgresUserByToken(token: string | undefined): Promise<UserRow | undefined> {
  if (!token) return undefined;
  const { data, error } = await getClient().from("tokens")
    .select("user_id").eq("token", token).maybeSingle();
  fail("token lookup", error);
  return data ? getPostgresUser(data.user_id) : undefined;
}

export async function getPostgresUserByVisitor(visitor: string | undefined): Promise<UserRow | undefined> {
  if (!visitor) return undefined;
  const { data, error } = await getClient().from("visitors")
    .select("user_id").eq("visitor", visitor).maybeSingle();
  fail("visitor lookup", error);
  return data ? getPostgresUser(data.user_id) : undefined;
}

export async function createPostgresToken(userId: string): Promise<string> {
  const token = crypto.randomBytes(24).toString("base64url");
  const { error } = await getClient().from("tokens")
    .insert({ token, user_id: userId, created: Date.now() });
  fail("token creation", error);
  return token;
}

export async function rememberPostgresVisitor(visitor: string | undefined, userId: string): Promise<void> {
  if (!visitor) return;
  const { error } = await getClient().from("visitors")
    .upsert({ visitor, user_id: userId }, { onConflict: "visitor" });
  fail("visitor persistence", error);
}

export async function deletePostgresToken(token: string | undefined): Promise<void> {
  if (!token) return;
  const { error } = await getClient().from("tokens").delete().eq("token", token);
  fail("token deletion", error);
}

export async function deletePostgresVisitor(visitor: string | undefined): Promise<void> {
  if (!visitor) return;
  const { error } = await getClient().from("visitors").delete().eq("visitor", visitor);
  fail("visitor deletion", error);
}

/** Explicitly used by integration tests to verify connectivity before startup. */
/** Load editable player rows from the durable store for the async player-data bootstrap. */
export async function getPostgresPlayerRows(): Promise<{
  overrides: Array<{ pid: string; data: string; by: string | null; updated: number | null }>;
  customs: Array<{ pid: string; data: string; by: string | null; created: number | null }>;
}> {
  const client = getClient();
  const [overridesResult, customsResult] = await Promise.all([
    client.from("player_overrides").select("pid,data,by,updated"),
    client.from("custom_players").select("pid,data,by,created"),
  ]);
  fail("player overrides lookup", overridesResult.error);
  fail("custom players lookup", customsResult.error);
  return {
    // Ownership metadata is required by the existing edit/revert/delete authorization checks.
    overrides: (overridesResult.data || []) as Array<{ pid: string; data: string; by: string | null; updated: number | null }>,
    customs: (customsResult.data || []) as Array<{ pid: string; data: string; by: string | null; created: number | null }>,
  };
}

/** Ownership conflict raised when a player row belongs to another account. */
export class PostgresPlayerOwnershipError extends Error {
  constructor() {
    super("Another user owns this player edit. Only its creator can change or remove it.");
    this.name = "PostgresPlayerOwnershipError";
  }
}

export interface PostgresOwnedPlayerRow {
  pid: string;
  data: string;
  by: string | null;
  updated?: number | null;
  created?: number | null;
}

async function getOwnedPlayerRow(table: "player_overrides" | "custom_players", pid: string): Promise<PostgresOwnedPlayerRow | undefined> {
  const columns = table === "player_overrides"
    ? "pid,data,by,updated"
    : "pid,data,by,created";
  const { data, error } = await getClient().from(table)
    .select(columns).eq("pid", pid).maybeSingle();
  fail(`${table} lookup`, error);
  return (data || undefined) as PostgresOwnedPlayerRow | undefined;
}

/**
 * Save an edit without allowing a different account to take over an existing
 * player's edit. The conditional update makes the ownership check atomic.
 */
export async function savePostgresPlayerOverride(pid: string, data: string, actorId: string, updated = Date.now()): Promise<void> {
  const existing = await getOwnedPlayerRow("player_overrides", pid);
  if (!existing) {
    const { error } = await getClient().from("player_overrides")
      .insert({ pid, data, by: actorId, updated });
    fail("player override creation", error);
    return;
  }
  if (!canModifyPlayerOwnedBy(existing.by, actorId)) throw new PostgresPlayerOwnershipError();
  let query = getClient().from("player_overrides").update({ data, by: actorId, updated }).eq("pid", pid);
  query = existing.by !== null && existing.by !== undefined ? query.eq("by", existing.by) : query.is("by", null);
  const { data: saved, error } = await query.select("pid").maybeSingle();
  fail("player override update", error);
  if (!saved) throw new PostgresPlayerOwnershipError();
}

/** Delete an edit only if it is unowned legacy data or belongs to the caller. */
export async function deletePostgresPlayerOverride(pid: string, actorId: string): Promise<boolean> {
  const existing = await getOwnedPlayerRow("player_overrides", pid);
  if (!existing) return false;
  if (existing.by && existing.by !== actorId) throw new PostgresPlayerOwnershipError();
  let query = getClient().from("player_overrides").delete().eq("pid", pid);
  query = existing.by !== null && existing.by !== undefined ? query.eq("by", existing.by) : query.is("by", null);
  const { data, error } = await query.select("pid").maybeSingle();
  fail("player override deletion", error);
  if (!data) throw new PostgresPlayerOwnershipError();
  return true;
}

/** Insert an imported player; its creator is recorded for later authorization. */
export async function createPostgresCustomPlayer(row: {
  pid: string; data: string; actorId: string; created?: number;
}): Promise<void> {
  const { error } = await getClient().from("custom_players").insert({
    pid: row.pid, data: row.data, by: row.actorId, created: row.created ?? Date.now(),
  });
  fail("custom player creation", error);
}

/** Delete an imported player only for its creator (or unowned legacy rows). */
export async function deletePostgresCustomPlayer(pid: string, actorId: string): Promise<boolean> {
  const existing = await getOwnedPlayerRow("custom_players", pid);
  if (!existing) return false;
  if (existing.by && existing.by !== actorId) throw new PostgresPlayerOwnershipError();
  let query = getClient().from("custom_players").delete().eq("pid", pid);
  query = existing.by !== null && existing.by !== undefined ? query.eq("by", existing.by) : query.is("by", null);
  const { data, error } = await query.select("pid").maybeSingle();
  fail("custom player deletion", error);
  if (!data) throw new PostgresPlayerOwnershipError();
  return true;
}

export async function verifyPostgresReady(): Promise<void> {
  const { error } = await getClient().from("users").select("id", { head: true, count: "exact" }).limit(1);
  fail("readiness check", error);
}


/** PostgreSQL adapter for the shared asynchronous player-data loader. */
export const postgresPlayerRowsRepository = createPlayerRowsRepository(getPostgresPlayerRows);


export interface PostgresRoomRow {
  code: string;
  state: string;
  updated: number | null;
  host_id: string | null;
  mode: string | null;
  public: number | null;
  status: string | null;
  name: string | null;
}

/** Check room-code uniqueness in the durable store before creating a room. */
export async function postgresRoomExists(code: string): Promise<boolean> {
  const { data, error } = await getClient().from("rooms")
    .select("code").eq("code", code).maybeSingle();
  fail("room existence lookup", error);
  return !!data;
}

/** Load all recoverable rooms; callers restore timers and offline member state. */
export async function getPostgresActiveRooms(): Promise<PostgresRoomRow[]> {
  const { data, error } = await getClient().from("rooms")
    .select("code,state,updated,host_id,mode,public,status,name")
    .neq("status", "archived");
  fail("active room lookup", error);
  return (data || []) as PostgresRoomRow[];
}

/** Persist the complete authoritative room snapshot and its searchable metadata atomically. */
export async function savePostgresRoom(state: RoomStorageState, updated = Date.now()): Promise<void> {
  const row = toRoomStorageRow(state, updated);
  const { error } = await getClient().from("rooms").upsert(row, { onConflict: "code" });
  fail("room save", error);
}

/** Load and validate durable room snapshots before the room engine restores timers. */
export async function restorePostgresRoomStates(): Promise<{
  rooms: RoomStorageState[];
  errors: { code: string; message: string }[];
}> {
  const rows = await getPostgresActiveRooms();
  return restoreRoomStorageRows<RoomStorageState>(rows);
}

/** Idempotently persist a room membership when a user joins. */
export async function addPostgresRoomMember(code: string, userId: string): Promise<void> {
  const { error } = await getClient().from("room_members")
    .upsert({ code, user_id: userId }, { onConflict: "code,user_id", ignoreDuplicates: true });
  fail("room membership save", error);
}

/** Store a durable tournament or season record. */
export async function addPostgresGameRecord(record: {
  code: string;
  season: number;
  kind: string;
  value: number;
  pid?: string | null;
  team?: string | null;
  owner?: string | null;
  label?: string | null;
  ts?: number;
}): Promise<void> {
  const { error } = await getClient().from("game_records").insert({
    code: record.code,
    season: record.season,
    kind: record.kind,
    value: record.value,
    pid: record.pid ?? null,
    team: record.team ?? null,
    owner: record.owner ?? null,
    label: record.label ?? null,
    ts: record.ts ?? Date.now(),
  });
  fail("game record insert", error);
}


/** Ready-to-inject durable room repository; not activated until the room engine is async. */
export const postgresRoomRepository = createRoomPersistenceRepository({
  exists: postgresRoomExists,
  loadActive: getPostgresActiveRooms,
  save: savePostgresRoom,
  addMember: addPostgresRoomMember,
});

/** Save a simulated match result using the durable composite room/season/match key. */
async function savePostgresTournamentMatch(row: { code: string; season: number; n: number; data: string }): Promise<void> {
  const { error } = await getClient().from("matches")
    .upsert(row, { onConflict: "code,season,n" });
  fail("tournament match save", error);
}

async function savePostgresTournamentMatchWithRecords(
  row: { code: string; season: number; n: number; data: string },
  records: TournamentGameRecord[],
): Promise<void> {
  const { error } = await getClient().rpc("save_tournament_match_and_records", {
    p_code: row.code,
    p_season: row.season,
    p_n: row.n,
    p_data: row.data,
    p_records: records,
  });
  fail("atomic tournament match and records save", error);
}

/** Read one persisted simulated match result. */
async function getPostgresTournamentMatch(code: string, season: number, n: number) {
  const { data, error } = await getClient().from("matches")
    .select("code,season,n,data")
    .eq("code", code).eq("season", season).eq("n", n).maybeSingle();
  fail("tournament match lookup", error);
  return data as { code: string; season: number; n: number; data: string } | null;
}

/** Ready-to-inject durable match repository; tournament runtime remains SQLite until async cutover. */
export const postgresTournamentMatchRepository = createTournamentMatchRepository({
  save: savePostgresTournamentMatch,
  saveWithRecords: savePostgresTournamentMatchWithRecords,
  get: getPostgresTournamentMatch,
});

/** Batch writer for season records; tournament runtime remains on SQLite until async cutover. */
export const postgresTournamentGameRecordRepository = createTournamentGameRecordRepository({
  append: async (records: TournamentGameRecord[]) => {
    const { error } = await getClient().from("game_records").insert(records);
    fail("tournament game-record batch insert", error);
  },
});

