import { test } from "node:test";
import assert from "node:assert/strict";
import { concentrationProfile, concentrationLabel } from "../src/concentration.js";

const rows = (...pcts) => pcts.map((percentage, i) => ({ rank: i + 1, percentage }));

test("one dominant holder reads high even at the same top-10 sum", () => {
  const whale = concentrationProfile(rows(70));
  const spread = concentrationProfile(rows(7, 7, 7, 7, 7, 7, 7, 7, 7, 7));
  assert.equal(whale.top10Percent, 70);
  assert.equal(spread.top10Percent, 70);
  assert.equal(whale.top10Hhi, 4900);
  assert.equal(spread.top10Hhi, 490);
  assert.equal(whale.label, "High");
  assert.equal(spread.label, "Lower");
});

test("profile reports largest, top3, top10 and row count", () => {
  const p = concentrationProfile(rows("40", "20", "10", "5"));
  assert.deepEqual(p, {
    holderRows: 4, largestPercent: 40, top3Percent: 70,
    top10Percent: 75, top10Hhi: 2125, label: "Moderate", partial: true,
  });
});

test("rows are sorted and capped at ten", () => {
  const p = concentrationProfile(rows(1, 40, 2, 3, 4, 5, 6, 7, 8, 9, 10));
  assert.equal(p.holderRows, 10);
  assert.equal(p.largestPercent, 40);
  assert.equal(p.top10Percent, 94);
});

test("missing or invalid holder data yields null, never a guess", () => {
  assert.equal(concentrationProfile(null), null);
  assert.equal(concentrationProfile([]), null);
  assert.equal(concentrationProfile(rows("x", -5, 101)), null);
});

test("label thresholds are fixed", () => {
  assert.equal(concentrationLabel(1499), "Lower");
  assert.equal(concentrationLabel(1500), "Moderate");
  assert.equal(concentrationLabel(2500), "Moderate");
  assert.equal(concentrationLabel(2501), "High");
  assert.equal(concentrationLabel(null), null);
});

test("impossible top-10 sum is unknown, never clamped or shown above 100", () => {
  // Hand values: 70 + 70 = 140 cannot be shares of one supply.
  assert.equal(concentrationProfile(rows(70, 70)), null);
  // Boundary with the scoring rounding tolerance: 70 + 30.5 = 100.5 reads,
  // HHI by hand 4900 + 930.25 = 5830.25, rounded 5830.
  const edge = concentrationProfile(rows(70, 30.5));
  assert.equal(edge.top10Percent, 100.5);
  assert.equal(edge.top10Hhi, 5830);
  assert.equal(concentrationProfile(rows(70, 30.6)), null);
});

test("corrupt rows and duplicate holders fail closed instead of being filtered", () => {
  // Filtering the bad row would invent a clean 100 from corrupt data.
  assert.equal(concentrationProfile(rows(70, -5, 30)), null);
  assert.equal(concentrationProfile(rows(70, "x")), null);
  assert.equal(concentrationProfile(rows(70, 101)), null);
  const dup = [
    { address: "HolderA", percentage: 40 },
    { address: "HolderA", percentage: 40 },
  ];
  assert.equal(concentrationProfile(dup), null);
  const distinct = concentrationProfile([
    { address: "HolderA", percentage: 40 },
    { address: "HolderB", percentage: 40 },
  ]);
  assert.equal(distinct.top10Percent, 80);
  assert.equal(distinct.top10Hhi, 3200);
});
