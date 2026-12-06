import assert from "node:assert/strict";
import { sampleShuffled, shufflePlayers } from "../server/shuffle.ts";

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

const sampled = sampleShuffled(snapshot, 25);
assert.equal(sampled.length, 25, "sample returns the requested number of items");
assert.equal(new Set(sampled).size, 25, "sample contains no duplicates");
assert.ok(sampled.every((id) => snapshot.includes(id)), "sample only contains source items");
assert.deepEqual(snapshot, original.map((item) => item.id), "sampling does not mutate its source");
assert.deepEqual(sampleShuffled(snapshot, 0), [], "zero-sized sample is empty");
assert.deepEqual(sampleShuffled(snapshot, -3), [], "negative sample size is clamped to zero");

console.log("Shuffled sampling tests passed.");
