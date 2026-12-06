import assert from "node:assert/strict";
import { createPostgresAuthService, createPostgresIdentityResolver } from "../server/postgres-auth.ts";

const account = { id: "account-1", username: "abhi", avatar: null, bio: null, privacy: "friends", xp: 0, settings: "{}", guest: 0, created: 1 };
const guest = { ...account, id: "guest-1", username: "guest", guest: 1 };
const loginRecord = { ...account, pass: "stored-hash", salt: "salt" };
const calls = [];
let createConflict = false;
const store = {
  async getUserByToken(token) { calls.push(`token:${token ?? "-"}`); return token === "valid-token" ? account : undefined; },
  async getUserByVisitor(visitor) { calls.push(`visitor:${visitor ?? "-"}`); return visitor === "visitor-1" ? guest : undefined; },
  async getLoginUser(username) { calls.push(`login:${username}`); return username.toLowerCase() === "abhi" ? loginRecord : undefined; },
  async createUser(input) {
    calls.push(`create-user:${input.username}`);
    if (createConflict) throw new Error("duplicate username");
    return { ...account, id: input.id, username: input.username, guest: input.guest ? 1 : 0 };
  },
  async upgradeGuest(id, username, _password) {
    calls.push(`upgrade:${id}:${username}`);
    return id === guest.id ? { ...guest, username, guest: 0 } : undefined;
  },
  verifyPassword(password, user) { calls.push(`verify:${password}`); return password === "correct" && user.pass === loginRecord.pass; },
  async createToken(userId) { calls.push(`create-token:${userId}`); return "new-token"; },
  async rememberVisitor(visitor, userId) { calls.push(`remember:${visitor ?? "-"}:${userId}`); },
  async deleteToken(token) { calls.push(`delete-token:${token ?? "-"}`); },
  async deleteVisitor(visitor) { calls.push(`delete-visitor:${visitor ?? "-"}`); },
  async updateUserProfile(id, patch) {
    calls.push(`profile:${id}`);
    return id === account.id ? { ...account, ...patch } : undefined;
  },
};

const auth = createPostgresAuthService(store);

// Identity resolution: bearer token first, visitor identity as fallback.
assert.equal((await auth.resolveIdentity("valid-token", "visitor-1"))?.id, "account-1");
assert.deepEqual(calls.splice(0), ["token:valid-token"]);
assert.equal((await auth.resolveIdentity("expired-token", "visitor-1"))?.id, "guest-1");
assert.deepEqual(calls.splice(0), ["token:expired-token", "visitor:visitor-1"]);
assert.equal(await auth.resolveIdentity(undefined, undefined), undefined);
assert.deepEqual(calls.splice(0), ["token:-", "visitor:-"]);

// Login rejects unknown users and bad passwords, then creates a durable session.
assert.equal(await auth.login("missing", "correct"), undefined);
assert.deepEqual(calls.splice(0), ["login:missing"]);
assert.equal(await auth.login("abhi", "wrong"), undefined);
assert.deepEqual(calls.splice(0), ["login:abhi", "verify:wrong"]);
const login = await auth.login(" Abhi ", "correct", "visitor-1");
assert.equal(login?.token, "new-token");
assert.equal(login?.user.id, "account-1");
assert.equal("pass" in (login?.user || {}), false, "password hash is never returned");
assert.deepEqual(calls.splice(0), ["login:Abhi", "verify:correct", "create-token:account-1", "remember:visitor-1:account-1"]);

// Guest creation persists a server-side identity and visitor mapping.
const createdGuest = await auth.createGuest("Owner4821", "visitor-guest");
assert.equal(createdGuest?.user.username, "Owner4821");
assert.equal(createdGuest?.user.guest, 1);
assert.equal(createdGuest?.token, "new-token");
const guestCreateCalls = calls.splice(0);
assert.equal(guestCreateCalls[0], "create-user:Owner4821");
assert.ok(guestCreateCalls[1].startsWith("create-token:"));
assert.ok(guestCreateCalls[2].startsWith("remember:visitor-guest:"));

// Guest creation stores a random private password and creates a durable session.
const guestSession = await auth.createGuest("Anonymous", "visitor-guest");
assert.equal(guestSession?.user.username, "Anonymous");
assert.equal(guestSession?.user.guest, 1);
assert.equal(guestSession?.token, "new-token");
assert.deepEqual(calls.splice(0).map(x => x.startsWith("create-user:") ? "create-user:Anonymous" : x), [
  "create-user:Anonymous",
  `create-token:${guestSession.user.id}`,
  `remember:visitor-guest:${guestSession.user.id}`,
]);

// Register a new account, or upgrade an existing guest without changing its ID.
const registered = await auth.register("new-user", "secret", "visitor-2");
assert.equal(registered?.user.username, "new-user");
assert.notEqual(registered?.user.id, "");
assert.deepEqual(calls.splice(0).map(x => x.startsWith("create-user:") ? "create-user:new-user" : x), [
  "create-user:new-user",
  `create-token:${registered.user.id}`,
  `remember:visitor-2:${registered.user.id}`,
]);
const upgraded = await auth.register("parent", "secret", "visitor-1", guest);
assert.equal(upgraded?.user.id, guest.id, "guest upgrade preserves account ID");
assert.equal(upgraded?.user.guest, 0);
assert.deepEqual(calls.splice(0), [
  "upgrade:guest-1:parent",
  "create-token:guest-1",
  "remember:visitor-1:guest-1",
]);

// Profile changes are routed through the durable account store.
const updatedProfile = await auth.updateProfile(account.id, {
  bio: "Auction strategist",
  avatar: "avatar.png",
  privacy: "private",
  settings: JSON.stringify({ theme: "dark" }),
});
assert.equal(updatedProfile?.bio, "Auction strategist");
assert.equal(updatedProfile?.privacy, "private");
assert.equal(updatedProfile?.settings, JSON.stringify({ theme: "dark" }));
assert.deepEqual(calls.splice(0), [`profile:${account.id}`]);
assert.equal(await auth.updateProfile("missing-user", { bio: "ignored" }), undefined);
assert.deepEqual(calls.splice(0), ["profile:missing-user"]);

// A failed visitor persistence rolls back the just-created token.
const rollbackStore = {
  ...store,
  async rememberVisitor() { throw new Error("visitor write failed"); },
};
const rollbackAuth = createPostgresAuthService(rollbackStore);
await assert.rejects(() => rollbackAuth.createSession("account-1", "visitor-1"), /visitor write failed/);
assert.equal(calls.at(-1), "delete-token:new-token");
calls.splice(0);

// Logout clears both identities.
await auth.endSession("new-token", "visitor-1");
assert.deepEqual(calls.splice(0).sort(), ["delete-token:new-token", "delete-visitor:visitor-1"]);

console.log("PostgreSQL auth service tests passed.");

const resolverCalls = [];
const resolverService = {
  async resolveIdentity(token, visitor) {
    resolverCalls.push({ token, visitor });
    return token === "valid-token" ? account : visitor === "visitor-1" ? guest : undefined;
  },
};
const identityResolver = createPostgresIdentityResolver(resolverService);
assert.equal(await identityResolver("valid-token", "visitor-1"), account);
assert.equal(await identityResolver(undefined, "visitor-1"), guest);
assert.deepEqual(resolverCalls, [
  { token: "valid-token", visitor: "visitor-1" },
  { token: undefined, visitor: "visitor-1" },
]);
