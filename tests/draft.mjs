import assert from "node:assert/strict";
import { buildDraftOrder } from "../server/draft.ts";

const teams = ["MI", "CSK", "RCB", "KKR"];

assert.deepEqual(buildDraftOrder(teams, 0, "snake"), []);
assert.deepEqual(buildDraftOrder(teams, 1, "snake"), teams);
assert.deepEqual(buildDraftOrder(teams, 2, "snake"), [...teams, ...teams.slice().reverse()]);
assert.deepEqual(buildDraftOrder(teams, 3, "snake"), [...teams, ...teams.slice().reverse(), ...teams]);

assert.deepEqual(buildDraftOrder(teams, 1, "snake_reverse"), [...teams].reverse());
assert.deepEqual(buildDraftOrder(teams, 2, "snake_reverse"), [...teams].reverse().concat(teams));

const randomOrder = buildDraftOrder(teams, 8, "random_draft");
assert.equal(randomOrder.length, teams.length * 8);
const rounds = Array.from({ length: 8 }, (_, i) => randomOrder.slice(i * teams.length, (i + 1) * teams.length));
for (const round of rounds) {
  assert.deepEqual([...round].sort(), [...teams].sort(), "each round contains every team exactly once");
}
assert.ok(new Set(rounds.map((round) => round.join(","))).size > 1, "round order is freshly randomized");

console.log("Draft order tests passed.");
