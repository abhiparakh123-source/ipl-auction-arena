import assert from "node:assert/strict";
import { applyIplCareerRating, calculateIplCareerRatings } from "../server/ipl-career-rating.ts";

const star = {
  role: "Batter",
  ratings: { overall: 99, form: 99, consistency: 70 },
  ipl: { matches: 150, bat: { runs: 5200, balls: 3500, outs: 130 }, bowl: { runs: 500, balls: 300, wkts: 10 } },
};
const before = structuredClone(star);
const ratings = calculateIplCareerRatings(star);
assert.ok(ratings);
assert.equal(ratings.form, null);
assert.ok(ratings.overall > 70, "strong full-career batting record should earn a strong rating");
assert.ok(ratings.overall <= 99);
assert.deepEqual(star, before, "rating calculation must not mutate source data");

const sameCareerDifferentRecentForm = applyIplCareerRating({
  ...star,
  ratings: { overall: 10, form: 1 },
});
assert.deepEqual(sameCareerDifferentRecentForm.ratings && {
  bat: sameCareerDifferentRecentForm.ratings.bat,
  bowl: sameCareerDifferentRecentForm.ratings.bowl,
  overall: sameCareerDifferentRecentForm.ratings.overall,
  form: sameCareerDifferentRecentForm.ratings.form,
}, ratings, "recent-form and previous overall values must not affect career rating");

const bowler = calculateIplCareerRatings({
  role: "Bowler",
  ipl: { matches: 100, bat: { runs: 300, balls: 400, outs: 40 }, bowl: { runs: 2800, balls: 2100, wkts: 120 } },
});
assert.ok(bowler && bowler.overall > 60, "career wicket-taking and economy should drive bowler rating");

const allRounder = calculateIplCareerRatings({
  role: "All-rounder",
  ipl: { matches: 80, bat: { runs: 1800, balls: 1300, outs: 60 }, bowl: { runs: 1500, balls: 1100, wkts: 65 } },
});
assert.ok(allRounder && allRounder.overall > 50);

const noIpl = { role: "Batter", ratings: { overall: 55 } };
assert.equal(calculateIplCareerRatings(noIpl), null);
assert.equal(applyIplCareerRating(noIpl), noIpl, "players without IPL career stats keep their existing fallback ratings");

const tinySample = calculateIplCareerRatings({
  role: "Batter",
  ipl: { matches: 1, bat: { runs: 100, balls: 20, outs: 1 }, bowl: { runs: 0, balls: 0, wkts: 0 } },
});
assert.ok(tinySample && tinySample.overall < 70, "small samples are regressed toward baseline");


import fs from "node:fs";
import path from "node:path";

const playersPath = path.resolve(process.cwd(), "server/data/players.json");
const dataset = JSON.parse(fs.readFileSync(playersPath, "utf8"));
let audited = 0;
for (const player of dataset.players) {
  const career = calculateIplCareerRatings(player);
  if (!player.ipl || player.ipl.matches <= 0) {
    assert.equal(career, null, `${player.name}: no IPL career should keep fallback ratings`);
    continue;
  }
  assert.ok(career, `${player.name}: IPL career should produce a rating`);
  for (const key of ["bat", "bowl", "overall"]) {
    assert.ok(Number.isFinite(career[key]), `${player.name}: ${key} rating must be finite`);
    assert.ok(career[key] >= 20 && career[key] <= 99, `${player.name}: ${key} rating must be within bounds`);
  }
  assert.equal(career.form, null, `${player.name}: recent form must not affect career rating`);
  audited++;
}
assert.ok(audited > 700, "the full IPL player dataset should be audited");
console.log(`Audited career ratings for ${audited} IPL players.`);

console.log("IPL career rating tests passed.");
