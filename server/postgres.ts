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

export async function verifyPostgresReady(): Promise<void> {
  const { error } = await getClient().from("users").select("id", { head: true, count: "exact" }).limit(1);
  fail("readiness check", error);
}
