import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

// Run the exact browser file, not a copy of its logic. Expected orders
// below are derived by hand from the fixture table. Audit rank order
// is the array order: A, B, C, D.
const source = readFileSync(new URL("../public/filter.js", import.meta.url), "utf8");
const sandbox = {};
vm.runInNewContext(source, sandbox);
const { sortTokens, SORT_KEYS } = sandbox.TokenFilter;

const tokens = [
  { symbol: "AAA", mint: "MintA111", valueUsd: 20, score: 90, coveragePercent: 80 },
  { symbol: "BBB", mint: "MintB222", valueUsd: 50, score: 70, coveragePercent: 40 },
  { symbol: "CCC", mint: "MintC333", valueUsd: null, score: null, coveragePercent: 100 },
  { symbol: "DDD", mint: "MintD444", valueUsd: 50, score: 70, coveragePercent: null },
];
const mints = (list) => list.map((t) => t.mint);

test("sort keys are the four documented orders", () => {
  assert.deepEqual([...SORT_KEYS], ["risk", "value", "score", "coverage"]);
});

test("risk and unknown keys keep audit rank order on a copy", () => {
  assert.deepEqual(mints(sortTokens(tokens, "risk")),
    ["MintA111", "MintB222", "MintC333", "MintD444"]);
  assert.deepEqual(mints(sortTokens(tokens, "bogus")),
    ["MintA111", "MintB222", "MintC333", "MintD444"]);
  assert.notEqual(sortTokens(tokens, "risk"), tokens);
  assert.equal(sortTokens(null, "value").length, 0);
});

test("value sorts highest first, ties keep rank, unpriced last", () => {
  // B and D tie at 50, B ranked first. A is 20. C has no price and
  // must stay visible last, never treated as zero value.
  assert.deepEqual(mints(sortTokens(tokens, "value")),
    ["MintB222", "MintD444", "MintA111", "MintC333"]);
});

test("score sorts highest first, unscored last", () => {
  assert.deepEqual(mints(sortTokens(tokens, "score")),
    ["MintA111", "MintB222", "MintD444", "MintC333"]);
});

test("coverage sorts lowest first, missing coverage last", () => {
  // B 40, A 80, C 100, D unknown. Unknown is not zero coverage.
  assert.deepEqual(mints(sortTokens(tokens, "coverage")),
    ["MintB222", "MintA111", "MintC333", "MintD444"]);
});

test("sorting never mutates the audit order", () => {
  sortTokens(tokens, "value");
  sortTokens(tokens, "coverage");
  assert.deepEqual(mints(tokens),
    ["MintA111", "MintB222", "MintC333", "MintD444"]);
});
