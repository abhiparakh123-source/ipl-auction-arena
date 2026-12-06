import assert from "node:assert/strict";
import { getWebSocketCredentials, resolveWebSocketIdentity } from "../server/ws-auth.ts";

const request = {
  url: "/ws?token=query-token&visitor=query-visitor",
  headers: { "x-visitor-id": "header-visitor" },
};
assert.deepEqual(getWebSocketCredentials(request), {
  token: "query-token",
  visitor: "header-visitor",
});

const calls = [];
const identity = { id: "durable-user", username: "abhi" };
const resolved = await resolveWebSocketIdentity(request, async (token, visitor) => {
  calls.push({ token, visitor });
  return identity;
});
assert.equal(resolved, identity);
assert.deepEqual(calls, [{ token: "query-token", visitor: "header-visitor" }]);

const visitorOnlyRequest = { url: "/ws?visitor=fallback", headers: {} };
assert.deepEqual(getWebSocketCredentials(visitorOnlyRequest), {
  token: undefined,
  visitor: "fallback",
});
await assert.rejects(
  () => resolveWebSocketIdentity(request, async () => { throw new Error("database unavailable"); }),
  /database unavailable/,
);

console.log("WebSocket identity adapter tests passed.");
