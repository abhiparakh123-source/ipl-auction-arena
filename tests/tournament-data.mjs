import assert from "node:assert/strict";
import { createAtomicTournamentMatchWriter, createTournamentMatchRepository, fromTournamentMatchRow, persistTournamentMatchWithRecords, toTournamentMatchRow } from "../server/tournament-data.ts";

const match = {
  stage: "league", n: 4, winner: "MI", margin: "12 runs",
  innings: [{
    team: "MI", bowlingTeam: "CSK", runs: 230, wkts: 4,
    batting: [{ pid: "p1", runs: 100, balls: 60, out: "not out" }],
    bowling: [{ pid: "p2", wkts: 4, runs: 30 }],
  }],
};
const row = toTournamentMatchRow("ROOM01", 2, match);
assert.equal(row.code, "ROOM01");
assert.equal(row.season, 2);
assert.equal(row.n, 4);
assert.deepEqual(fromTournamentMatchRow(row), match);
assert.throws(() => toTournamentMatchRow("", 1, match), /Invalid tournament match identity/);
assert.throws(() => toTournamentMatchRow("ROOM01", 0, match), /Invalid tournament match identity/);
assert.throws(() => fromTournamentMatchRow({ ...row, n: 5 }), /failed validation/);
assert.throws(() => fromTournamentMatchRow({ ...row, code: "" }), /invalid identity/);
assert.throws(() => fromTournamentMatchRow({ ...row, season: 0 }), /invalid identity/);
assert.throws(() => fromTournamentMatchRow({ ...row, data: "not-json" }), /invalid JSON/);
assert.throws(() => fromTournamentMatchRow({ ...row, data: "[]" }), /failed validation/);

let rpcCall = null;
const atomicWriter = createAtomicTournamentMatchWriter({
  async rpc(name, args) { rpcCall = { name, args }; return { error: null }; },
});
await atomicWriter(row, []);
assert.equal(rpcCall.name, "save_tournament_match_and_records");
assert.deepEqual(rpcCall.args, {
  p_code: row.code, p_season: row.season, p_n: row.n,
  p_data: row.data, p_records: [],
});
const failedAtomicWriter = createAtomicTournamentMatchWriter({
  async rpc() { return { error: "permission denied" }; },
});
await assert.rejects(() => failedAtomicWriter(row, []), /permission denied/);

let saved = null;
let savedWithRecords = null;
const repository = createTournamentMatchRepository({
  async save(value) { saved = value; },
  async saveWithRecords(value, records) { savedWithRecords = { value, records }; },
  async get(code, season, n) {
    return saved && saved.code === code && saved.season === season && saved.n === n ? saved : null;
  },
});
await repository.save("ROOM01", 2, match);
assert.deepEqual(saved, row);
const recordRows = [{ code: "ROOM01", season: 2, kind: "innings", value: 180, pid: "p1", team: "MI", owner: null, label: "180 (90)", ts: 123 }];
await repository.saveWithRecords("ROOM01", 2, match, recordRows);
assert.deepEqual(savedWithRecords, { value: row, records: recordRows });
const count = await persistTournamentMatchWithRecords(repository, "ROOM01", 2, match, "ipl", 456);
assert.equal(count, 3);
assert.deepEqual(savedWithRecords.value, row);
assert.deepEqual(savedWithRecords.records.map((record) => record.kind), ["team_total", "innings", "bowling"]);
assert.ok(savedWithRecords.records.every((record) => record.code === "ROOM01" && record.season === 2 && record.ts === 456));
assert.deepEqual(await repository.get("ROOM01", 2, 4), match);
assert.equal(await repository.get("ROOM01", 2, 5), null);
const mismatched = createTournamentMatchRepository({
  async save() {},
  async get() { return { ...row, code: "OTHER01" }; },
});
await assert.rejects(() => mismatched.get("ROOM01", 2, 4), /different match identity/);
const unsupported = createTournamentMatchRepository({
  async save() {},
  async get() { return null; },
});
await assert.rejects(() => unsupported.saveWithRecords("ROOM01", 2, match, []), /not supported/);
await assert.rejects(() => persistTournamentMatchWithRecords(unsupported, "ROOM01", 2, match), /not supported/);
const failing = createTournamentMatchRepository({
  async save() {},
  async saveWithRecords() { throw new Error("database transaction failed"); },
  async get() { return null; },
});
await assert.rejects(() => persistTournamentMatchWithRecords(failing, "ROOM01", 2, match), /database transaction failed/);

console.log("Tournament match persistence tests passed.");
