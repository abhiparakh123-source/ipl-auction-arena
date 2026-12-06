import assert from "node:assert/strict";
import { createPostgresAuthService, type PostgresAuthStore } from "../server/postgres-auth.ts";

const account = { id: "account-1", username: "abhi", avatar: null, bio: null, privacy: "friends", xp: 0, settings: "{}", guest: 0, created: 1 };
const guest = { ...account, id: "guest-1", username: "guest", guest: 1 };
const calls: string[] = [];
const store: PostgresAuthStore = {
  async getUserByToken(token) { calls.push(`token:${token ?? "-"}`); return token === "valid-token" ? account : undefined; },
  async getUserByVisitor(visitor) { calls.push(`visitor:${visitor ?? "-"}`); return visitor === "visitor-1" ? guest : undefined; },
  async createToken(userId) { calls.push(`create:${userId}`); return "new-token"; },
  async rememberVisitor(visitor, userId) { calls.push(`remember:${visitor ?? "-"}:${userId}`); },
  async deleteToken(token) { calls.push(`delete-token:${token ?? "-"}`); },
  async deleteVisitor(visitor) { calls.push(`delete-visitor:${visitor ?? "-"}`); },
};

const auth = createPostgresAuthService(store);

assert.equal((await auth.resolveIdentity("valid-token", "visitor-1"))?.id, "account-1", "valid token takes precedence");
assert.deepEqual(calls.splice(0), ["token:valid-token"]);

assert.equal((await auth.resolveIdentity("expired-token", "visitor-1"))?.id, "guest-1", "visitor is fallback when token is invalid");
assert.deepEqual(calls.splice(0), ["token:expired-token", "visitor:visitor-1"]);

assert.equal(await auth.resolveIdentity(undefined, undefined), undefined, "missing credentials resolve to anonymous");
assert.deepEqual(calls.splice(0), ["token:-", "visitor:-"]);

assert.equal(await auth.createSession("account-1", "visitor-1"), "new-token");
assert.deepEqual(calls.splice(0), ["create:account-1", "remember:visitor-1:account-1"]);

await auth.endSession("new-token", "visitor-1");
assert.deepEqual(calls.splice(0).sort(), ["delete-token:new-token", "delete-visitor:visitor-1"]);

console.log("PostgreSQL auth service tests passed.");
