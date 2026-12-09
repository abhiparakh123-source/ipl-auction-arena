import assert from "node:assert/strict";
import { withTournamentStateRollback, withTournamentStateRollbackAsync } from "../server/tournament-rollback.ts";

const season = { nextMatch: 2, table: [{ team: "MI", points: 4 }], fixtures: [{ n: 1, result: null }] };
const thrown = new Error("disk write failed");
assert.throws(() => withTournamentStateRollback(season, () => {
  season.nextMatch = 3;
  season.table[0].points = 6;
  season.fixtures[0].result = { winner: "MI" };
  throw thrown;
}), (error) => error === thrown);
assert.deepEqual(season, { nextMatch: 2, table: [{ team: "MI", points: 4 }], fixtures: [{ n: 1, result: null }] });

const result = withTournamentStateRollback(season, () => {
  season.nextMatch = 4;
  return "saved";
});
assert.equal(result, "saved");
assert.equal(season.nextMatch, 4);
console.log("Tournament rollback tests passed.");

const asyncState = { status: "league", fixtures: [{ n: 1, result: null }], stats: { p1: { runs: 0 } } };
await assert.rejects(() => withTournamentStateRollbackAsync(asyncState, async () => {
  asyncState.status = "complete";
  asyncState.fixtures[0].result = { winner: "MI" };
  asyncState.stats.p1.runs = 100;
  throw new Error("remote commit failed");
}), /remote commit failed/);
assert.deepEqual(asyncState, { status: "league", fixtures: [{ n: 1, result: null }], stats: { p1: { runs: 0 } } });
const asyncResult = await withTournamentStateRollbackAsync(asyncState, async () => {
  asyncState.status = "complete";
  return "saved";
});
assert.equal(asyncResult, "saved");
assert.equal(asyncState.status, "complete");
