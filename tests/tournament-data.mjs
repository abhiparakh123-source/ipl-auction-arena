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
const repository = createTournamentMatchRepository({
  async save(value) { saved = value; },
  async get(code, season, n) {
    return saved && saved.code === code && saved.season === season && saved.n === n ? saved : null;
  },
});
await repository.save("ROOM01", 2, match);
assert.deepEqual(saved, row);
assert.deepEqual(await repository.get("ROOM01", 2, 4), match);
assert.equal(await repository.get("ROOM01", 2, 5), null);

console.log("Tournament match persistence tests passed.");
