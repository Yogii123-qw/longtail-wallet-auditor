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
  const p = concentrationProfile(rows(1, 50, 2, 3, 4, 5, 6, 7, 8, 9, 10));
  assert.equal(p.holderRows, 10);
  assert.equal(p.largestPercent, 50);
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
