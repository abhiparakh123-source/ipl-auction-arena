import assert from "node:assert/strict";
import { createRoomPersistenceRepository, restoreRoomStorageRows, toRoomStorageRow } from "../server/room-data.ts";

const state = {
  code: "ABC234",
  name: "Evening auction",
  hostId: "host-1",
  mode: "classic",
  status: "auction",
  settings: { isPublic: true },
  members: [{ userId: "host-1", online: true }, { userId: "guest-1", online: true }],
  teams: [{ id: "MI", purse: 100 }],
};
const row = toRoomStorageRow(state, 123456);
assert.equal(row.code, state.code);
assert.equal(row.updated, 123456);
assert.equal(row.host_id, "host-1");
assert.equal(row.mode, "classic");
assert.equal(row.public, 1);
assert.equal(row.status, "auction");
assert.equal(row.name, "Evening auction");
assert.deepEqual(JSON.parse(row.state), state);
assert.equal(state.members.every((member) => member.online), true, "serialization must not mutate live room state");

const restored = restoreRoomStorageRows([row]);
assert.equal(restored.errors.length, 0);
assert.equal(restored.rooms.length, 1);
assert.equal(restored.rooms[0].members.every((member) => member.online === false), true, "all recovered members must start offline");
assert.equal(restored.rooms[0].teams[0].id, "MI");

const mixed = restoreRoomStorageRows([
  row,
  { code: "BROKEN", state: "not-json" },
  { code: "MISMATCH", state: JSON.stringify({ ...state, code: "OTHER" }) },
  { code: "NO-MEMBERS", state: JSON.stringify({ ...state, members: undefined }) },
  { code: "NO-TEAMS", state: JSON.stringify({ ...state, teams: undefined }) },
  { code: "NO-SETTINGS", state: JSON.stringify({ ...state, settings: null }) },
  { code: "BAD-MEMBER", state: JSON.stringify({ ...state, members: [null] }) },
]);
assert.equal(mixed.rooms.length, 1, "a damaged room must not block valid room recovery");
assert.deepEqual(mixed.errors.map((error) => error.code), ["BROKEN", "MISMATCH", "NO-MEMBERS", "NO-TEAMS", "NO-SETTINGS", "BAD-MEMBER"]);

const privateRow = toRoomStorageRow({ ...state, settings: { isPublic: false } }, 7);
assert.equal(privateRow.public, 0);
const operations = [];
const repository = createRoomPersistenceRepository({
  async exists(code) { operations.push(`exists:${code}`); return code === "ABC234"; },
  async loadActive() { operations.push("load"); return [row]; },
  async save(room, updated) { operations.push(`save:${room.code}:${updated}`); },
  async addMember(code, userId) { operations.push(`member:${code}:${userId}`); },
});
assert.equal(await repository.exists("ABC234"), true);
assert.equal(await repository.exists("NOT-FOUND"), false);
assert.deepEqual(await repository.loadActive(), [row]);
await repository.save(state, 88);
await repository.addMember("ABC234", "guest-2");
assert.deepEqual(operations, [
  "exists:ABC234",
  "exists:NOT-FOUND",
  "load",
  "save:ABC234:88",
  "member:ABC234:guest-2",
]);

console.log("Room storage serialization and recovery tests passed.");
