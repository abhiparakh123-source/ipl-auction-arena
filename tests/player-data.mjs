import assert from "node:assert/strict";
import { createPlayerRowsRepository, loadMergedPlayerRows, loadPlayerCatalogue, mergePlayerRows } from "../server/player-data.ts";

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



// The async repository boundary must await storage and preserve the same merge semantics.
let repositoryCalled = false;
const asyncResult = await loadMergedPlayerRows(base, {
  async loadPlayerRows() {
    repositoryCalled = true;
    await Promise.resolve();
    return {
      overrides: [{ pid: "base2", data: JSON.stringify({ ratings: { bowl: 65 } }) }],
      customs: [{ pid: "custom2", data: JSON.stringify({ name: "Async Custom" }) }],
    };
  },
});
assert.equal(repositoryCalled, true);
assert.deepEqual(asyncResult.base2.ratings, { bat: 40, bowl: 65 });
assert.equal(asyncResult.custom2.name, "Async Custom");
assert.equal(asyncResult.custom2.custom, true);
assert.equal(base.base2.ratings.bowl, undefined, "async loader does not mutate base data");

// Catalogue construction is also storage-independent and produces consistent indexes.
const catalogue = await loadPlayerCatalogue(base, {
  async loadPlayerRows() {
    return { overrides: [], customs: [{ pid: "catalogue1", data: JSON.stringify({ name: "Indexed Custom" }) }] };
  },
}, (player) => ({ id: player.id, name: player.name }));
assert.equal(catalogue.players.catalogue1.custom, true);
assert.deepEqual(catalogue.summariesById.catalogue1, { id: "catalogue1", name: "Indexed Custom" });
assert.equal(catalogue.summaries.length, 3);

// The repository adapter normalizes the persistence boundary and propagates failures.
let adapterLoaded = false;
const adaptedRepository = createPlayerRowsRepository(async () => {
  adapterLoaded = true;
  return { overrides: [{ pid: "base1", data: JSON.stringify({ name: "Adapter Edit" }) }], customs: [] };
});
const adaptedRows = await adaptedRepository.loadPlayerRows();
assert.equal(adapterLoaded, true);
assert.equal(adaptedRows.overrides[0].pid, "base1");
assert.deepEqual(adaptedRows.customs, []);
const brokenRepository = createPlayerRowsRepository(async () => { throw new Error("storage unavailable"); });
await assert.rejects(() => brokenRepository.loadPlayerRows(), /storage unavailable/);

console.log("Player data overlay tests passed.");
