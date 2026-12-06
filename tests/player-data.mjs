import assert from "node:assert/strict";
import { mergePlayerRows } from "../server/player-data.ts";

const base = {
  base1: { id: "base1", name: "Base Player", ratings: { bat: 70, bowl: 20 }, tags: ["base"] },
  base2: { id: "base2", name: "Second Player", ratings: { bat: 40 } },
};
const result = mergePlayerRows(base,
  [
    { pid: "base1", data: JSON.stringify({ name: "Edited Player", ratings: { bowl: 55 } }) },
    { pid: "missing", data: JSON.stringify({ name: "Must be ignored" }) },
    { pid: "custom1", data: JSON.stringify({ name: "Edited Custom", ratings: { bat: 88 } }) },
  ],
  [{ pid: "custom1", data: JSON.stringify({ name: "Custom Player", ratings: { bat: 60 } }) }],
);
assert.equal(result.base1.name, "Edited Player");
assert.deepEqual(result.base1.ratings, { bat: 70, bowl: 55 });
assert.deepEqual(result.base1.tags, ["base"]);
assert.equal(result.base1.edited, true);
assert.equal(result.custom1.name, "Edited Custom");
assert.equal(result.custom1.custom, true);
assert.equal(result.custom1.edited, true);
assert.equal(result.missing, undefined);
assert.equal(base.base1.name, "Base Player", "base data remains unchanged");
assert.deepEqual(base.base1.ratings, { bat: 70, bowl: 20 });

console.log("Player data overlay tests passed.");
