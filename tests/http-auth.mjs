import assert from "node:assert/strict";
import { getHttpIdentityCredentials, resolveHttpIdentity } from "../server/http-auth.ts";

const req = {
  headers: {
    authorization: "Bearer durable-token",
    "x-visitor-id": "browser-visitor",
  },
};
assert.deepEqual(getHttpIdentityCredentials(req), {
  token: "durable-token",
  visitor: "browser-visitor",
});

const calls = [];
const user = { id: "user-1", username: "abhi" };
assert.equal(await resolveHttpIdentity(req, async (token, visitor) => {
  calls.push({ token, visitor });
  return user;
}), user);
assert.deepEqual(calls, [{ token: "durable-token", visitor: "browser-visitor" }]);

assert.deepEqual(getHttpIdentityCredentials({ headers: {
  authorization: "Basic not-a-bearer",
  "x-visitor-id": ["not-a-single-value", "ignored"],
} }), { token: undefined, visitor: undefined });

assert.deepEqual(getHttpIdentityCredentials({ headers: {
  authorization: "Bearer   ",
  "x-visitor-id": "visitor-only",
} }), { token: undefined, visitor: "visitor-only" });

await assert.rejects(
  () => resolveHttpIdentity(req, async () => { throw new Error("storage offline"); }),
  /storage offline/,
);

console.log("HTTP identity adapter tests passed.");
