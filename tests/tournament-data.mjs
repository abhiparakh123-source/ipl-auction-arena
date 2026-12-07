import assert from "node:assert/strict";
import { createTournamentMatchRepository, fromTournamentMatchRow, toTournamentMatchRow } from "../server/tournament-data.ts";

const match = { stage: "league", n: 4, winner: "MI", margin: "12 runs", innings: [{ team: "MI", runs: 180 }] };
const row = toTournamentMatchRow("ROOM01", 2, match);
assert.equal(row.code, "ROOM01");
assert.equal(row.season, 2);
assert.equal(row.n, 4);
assert.deepEqual(fromTournamentMatchRow(row), match);
assert.throws(() => toTournamentMatchRow("", 1, match), /Invalid tournament match identity/);
assert.throws(() => toTournamentMatchRow("ROOM01", 0, match), /Invalid tournament match identity/);
assert.throws(() => fromTournamentMatchRow({ ...row, n: 5 }), /failed validation/);
assert.throws(() => fromTournamentMatchRow({ ...row, data: "not-json" }));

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
assert.deepEqual(await repository.get("ROOM01", 2, 4), match);
assert.equal(await repository.get("ROOM01", 2, 5), null);
const unsupported = createTournamentMatchRepository({
  async save() {},
  async get() { return null; },
});
await assert.rejects(() => unsupported.saveWithRecords("ROOM01", 2, match, []), /not supported/);

console.log("Tournament match persistence tests passed.");
