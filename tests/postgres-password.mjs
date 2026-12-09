import assert from "node:assert/strict";
import crypto from "node:crypto";
import { verifyPostgresPassword } from "../server/postgres.ts";

const password = "correct horse battery staple";
const salt = crypto.randomBytes(8).toString("base64url");
const user = {
  salt,
  pass: crypto.scryptSync(password, salt, 32).toString("hex"),
};

assert.equal(verifyPostgresPassword(password, user), true, "correct password verifies");
assert.equal(verifyPostgresPassword("incorrect password", user), false, "incorrect password is rejected");
assert.equal(verifyPostgresPassword(password, { salt, pass: "not-a-valid-hash" }), false, "malformed hash is rejected");
assert.equal(verifyPostgresPassword(password, { salt, pass: "a".repeat(63) }), false, "truncated hash is rejected");
assert.equal(verifyPostgresPassword(password, { salt, pass: "z".repeat(64) }), false, "non-hex hash is rejected");
assert.equal(verifyPostgresPassword(password, { salt: "", pass: user.pass }), false, "missing salt is rejected");
assert.equal(verifyPostgresPassword("", user), false, "empty password is rejected");

console.log("PostgreSQL password verification tests passed.");
