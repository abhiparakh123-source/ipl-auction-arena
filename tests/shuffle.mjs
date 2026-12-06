import assert from "node:assert/strict";
import { shufflePlayers } from "../server/shuffle.ts";

const empty = [];
assert.deepEqual(shufflePlayers(empty), []);
assert.deepEqual(shufflePlayers(["only"]), ["only"]);

const original = Array.from({ length: 100 }, (_, i) => ({ id: i }));
const snapshot = original.map((item) => item.id);
const shuffled = shufflePlayers(original);

assert.notEqual(shuffled, original, "shuffle returns a new array");
assert.deepEqual(original.map((item) => item.id), snapshot, "source array is not mutated");
assert.equal(shuffled.length, original.length, "no items are lost");
assert.deepEqual(
  shuffled.map((item) => item.id).sort((a, b) => a - b),
  snapshot,
  "every item appears exactly once",
);

const orders = new Set(
  Array.from({ length: 20 }, () => shufflePlayers(snapshot).join(",")),
);
assert.ok(orders.size > 1, "fresh shuffles should produce different orders");

console.log("Player shuffle tests passed.");
