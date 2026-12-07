import assert from "node:assert/strict";
import { buildTournamentGameRecords, createTournamentGameRecordRepository } from "../server/tournament-records.ts";

const match = { innings: [{
  team: "MI", bowlingTeam: "CSK", runs: 240, wkts: 8,
  batting: [{ pid: "batter", runs: 100, balls: 55, out: "not out" }, { pid: "small", runs: 89, balls: 40, out: "caught" }, { pid: "unknown", runs: 20, balls: 12, out: null }],
  bowling: [{ pid: "bowler", wkts: 5, runs: 31 }],
}] };
const rows = buildTournamentGameRecords("ROOM01", 3, match, "ipl", 123);
assert.equal(rows.length, 3);
assert.deepEqual(rows.map((r) => r.kind), ["team_total", "innings", "bowling"]);
assert.equal(rows[0].label, "MI 240/8");
assert.equal(rows[1].label, "100* (55)");
assert.equal(rows[2].value, 4969);
assert.ok(rows.every((r) => r.code === "ROOM01" && r.season === 3 && r.ts === 123 && r.owner === null));
assert.equal(buildTournamentGameRecords("ROOM01", 3, match, "odi", 123).length, 1);
assert.equal(buildTournamentGameRecords("ROOM01", 3, match, "t20i", 123).length, 3);
assert.equal(buildTournamentGameRecords("ROOM01", 3, match, "test", 123).length, 0);
assert.throws(() => buildTournamentGameRecords("", 1, match), /Invalid tournament game-record identity/);
assert.throws(() => buildTournamentGameRecords("ROOM01", 0, match), /Invalid tournament game-record identity/);

let appended = null;
const repository = createTournamentGameRecordRepository({
  async append(records) { appended = records; },
});
await repository.append(rows);
assert.deepEqual(appended, rows);
await repository.append([]);
assert.deepEqual(appended, rows);

console.log("Tournament game-record tests passed.");
