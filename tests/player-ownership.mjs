import assert from "node:assert/strict";
import { canModifyPlayerOwnedBy } from "../server/player-ownership.ts";

assert.equal(canModifyPlayerOwnedBy("user-a", "user-a"), true, "owner can edit");
assert.equal(canModifyPlayerOwnedBy("user-a", "user-b"), false, "another account cannot edit");
assert.equal(canModifyPlayerOwnedBy(null, "user-b"), true, "legacy unowned edits remain claimable");
assert.equal(canModifyPlayerOwnedBy(undefined, "user-b"), true, "missing legacy owner remains claimable");
assert.equal(canModifyPlayerOwnedBy("", "user-b"), true, "empty legacy owner remains claimable");

console.log("Player ownership policy tests passed.");
