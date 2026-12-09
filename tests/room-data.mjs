import assert from "node:assert/strict";
import { createRoomPersistenceQueue, createRoomPersistenceRepository, persistNewRoom, persistRoomMemberJoin, restoreRoomStorageRows, toRoomStorageRow } from "../server/room-data.ts";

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

const initialWrites = [];
await persistNewRoom({
  async save(savedState) { initialWrites.push("save:" + savedState.code); },
  async addMember(code, userId) { initialWrites.push("member:" + code + ":" + userId); },
}, state, "host-1", 77);
assert.deepEqual(initialWrites, ["save:ABC234", "member:ABC234:host-1"], "room snapshot must be saved before its host membership");

const failedInitialWrites = [];
await assert.rejects(() => persistNewRoom({
  async save() { failedInitialWrites.push("save"); throw new Error("snapshot unavailable"); },
  async addMember() { failedInitialWrites.push("member"); },
}, state, "host-1"), /snapshot unavailable/);
assert.deepEqual(failedInitialWrites, ["save"], "host membership must not be written when the room snapshot fails");


const joinWrites = [];
const joinQueue = createRoomPersistenceQueue();
const joiningState = { ...state, members: [...state.members, { userId: "guest-3", online: false }] };
await persistRoomMemberJoin(joinQueue, {
  async addMember(code, userId) { joinWrites.push("member:" + code + ":" + userId); },
  async save(snapshot, updated) { joinWrites.push("save:" + snapshot.code + ":" + snapshot.members.length + ":" + updated); },
}, joiningState, "guest-3", 99);
assert.deepEqual(joinWrites, ["member:ABC234:guest-3", "save:ABC234:3:99"], "join relation must be durable before a snapshot containing that member");
joiningState.members.push({ userId: "later-change", online: false });
await joinQueue.flush();
assert.equal(joinWrites[1], "save:ABC234:3:99", "queued snapshot must be immutable after scheduling");


const failedJoinWrites = [];
const failedJoinQueue = createRoomPersistenceQueue();
await assert.rejects(() => persistRoomMemberJoin(failedJoinQueue, {
  async addMember() { failedJoinWrites.push("member"); throw new Error("membership unavailable"); },
  async save() { failedJoinWrites.push("snapshot"); },
}, joiningState, "guest-3", 100), /membership unavailable/);
assert.deepEqual(failedJoinWrites, ["member"], "room snapshot must not advance when membership persistence fails");
await failedJoinQueue.enqueue(async () => { failedJoinWrites.push("recovered"); }, "recovery");
await failedJoinQueue.flush();
assert.equal(failedJoinWrites.at(-1), "recovered", "failed strict writes must not poison later queue operations");
\nconst writeOrder = [];
const queueErrors = [];
const queue = createRoomPersistenceQueue((error, label) => queueErrors.push({ error, label }));
let releaseFirst;
const firstWrite = queue.enqueue(() => new Promise((resolve) => {
  writeOrder.push("first-start");
  releaseFirst = () => { writeOrder.push("first-end"); resolve(); };
}), "first");
const secondWrite = queue.enqueue(async () => { writeOrder.push("second"); }, "second");
await Promise.resolve();
assert.deepEqual(writeOrder, ["first-start"], "writes must be serialized");
releaseFirst();
await Promise.all([firstWrite, secondWrite]);
assert.deepEqual(writeOrder, ["first-start", "first-end", "second"]);

await queue.enqueue(async () => { throw new Error("temporary database outage"); }, "failed");
await queue.enqueue(async () => { writeOrder.push("after-failure"); }, "recovery");
await queue.flush();
assert.deepEqual(queueErrors.map((entry) => entry.label), ["failed"]);
assert.equal(writeOrder.at(-1), "after-failure", "a failed write must not poison later saves");

console.log("Room storage serialization and recovery tests passed.");
