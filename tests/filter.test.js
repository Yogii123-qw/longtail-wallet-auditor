import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

// Run the exact browser file, not a copy of its logic. Expected values
// below are derived by hand from the fixture table.
const source = readFileSync(new URL("../public/filter.js", import.meta.url), "utf8");
const sandbox = {};
vm.runInNewContext(source, sandbox);
const { filterTokens, BANDS } = sandbox.TokenFilter;

const tokens = [
  { symbol: "AAA", name: "Alpha", mint: "MintA111", band: "Severe" },
  { symbol: "BBB", name: "Beta", mint: "MintB222", band: "High" },
  { symbol: null, name: null, mint: "MintC333", band: "Not scored" },
  { symbol: "DDD", name: "Delta", mint: "MintD444", band: "Lower" },
];

test("band list matches the scoring bands", () => {
  assert.deepEqual([...BANDS], ["Lower", "Moderate", "High", "Severe", "Not scored"]);
});

test("All band and empty query keep rank order", () => {
  assert.deepEqual(filterTokens(tokens, { band: "All", query: "" }).map((t) => t.mint),
    ["MintA111", "MintB222", "MintC333", "MintD444"]);
  assert.equal(filterTokens(tokens, {}).length, 4);
  assert.equal(filterTokens(null, { band: "All" }).length, 0);
});

test("band filter is exact, including Not scored", () => {
  assert.deepEqual(filterTokens(tokens, { band: "High" }).map((t) => t.symbol), ["BBB"]);
  assert.deepEqual(filterTokens(tokens, { band: "Not scored" }).map((t) => t.mint), ["MintC333"]);
  assert.equal(filterTokens(tokens, { band: "Moderate" }).length, 0);
});

test("search matches symbol, name, and mint case-insensitively", () => {
  assert.deepEqual(filterTokens(tokens, { query: "aaa" }).map((t) => t.mint), ["MintA111"]);
  assert.deepEqual(filterTokens(tokens, { query: "BETA" }).map((t) => t.mint), ["MintB222"]);
  assert.deepEqual(filterTokens(tokens, { query: " mintc " }).map((t) => t.mint), ["MintC333"]);
  assert.equal(filterTokens(tokens, { query: "zzz" }).length, 0);
});

test("band and search combine with AND, unknown band fails closed", () => {
  assert.equal(filterTokens(tokens, { band: "Severe", query: "alpha" }).length, 1);
  assert.equal(filterTokens(tokens, { band: "High", query: "alpha" }).length, 0);
  assert.equal(filterTokens(tokens, { band: "Critical" }).length, 0);
});
