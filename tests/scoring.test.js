import { test } from "node:test";
import assert from "node:assert/strict";
import {
  concentrationPoints,
  liquidityPoints,
  authorityPoints,
  holderCountPoints,
  marketPoints,
  scoreToken,
  riskBand,
} from "../src/scoring.js";

// Test fixtures only: fixed inputs with hand-checked expected outputs.
const cases = [
  ["concentration at 10 percent", () => concentrationPoints(10), 0],
  ["concentration at 80 percent", () => concentrationPoints(80), 25],
  ["concentration at 45 percent", () => concentrationPoints(45), 12.5],
  ["concentration missing", () => concentrationPoints(null), null],
  ["liquidity pool 100", () => liquidityPoints(100, null), 0],
  ["liquidity pool 0", () => liquidityPoints(0, null), 25],
  ["liquidity falls back to gt score", () => liquidityPoints(null, 60), 10],
  ["liquidity missing", () => liquidityPoints(null, null), null],
  // Hand values: corrupt pool 105 falls back to gt 60, 25*(1-0.6)=10.
  ["liquidity corrupt pool falls back to gt", () => liquidityPoints(105, 60), 10],
  ["liquidity negative pool falls back to gt 100", () => liquidityPoints(-10, 100), 0],
  ["liquidity both corrupt", () => liquidityPoints(105, 101), null],
  ["liquidity pool 0 beats gt 100", () => liquidityPoints(0, 100), 25],
  ["authority both revoked", () => authorityPoints(false, false), 0],
  ["authority mint only", () => authorityPoints(true, false), 10],
  ["authority both active", () => authorityPoints(true, true), 20],
  ["authority unknown", () => authorityPoints(null, null), null],
  ["holders 10000", () => holderCountPoints(10000), 0],
  ["holders 10", () => holderCountPoints(10), 15],
  ["holders missing", () => holderCountPoints(null), null],
  ["market calm and liquid", () => marketPoints(0, 1_000_000), 0],
  ["market wild and thin", () => marketPoints(-50, 100), 15],
  ["market change only", () => marketPoints(25, null), 7.5],
  ["market missing", () => marketPoints(null, null), null],
  ["band lower", () => riskBand(10), "Lower"],
  ["band severe", () => riskBand(90), "Severe"],
  ["band none", () => riskBand(null), "Not scored"],
];

for (const [name, run, expected] of cases) {
  test(name, () => {
    const actual = run();
    if (typeof expected === "number") assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} != ${expected}`);
    else assert.equal(actual, expected);
  });
}

test("full data token scores deterministically", () => {
  const input = {
    top10Percent: 45,
    poolScore: 60,
    gtScore: 55,
    mintAuthorityActive: true,
    freezeAuthorityActive: false,
    holderCount: 1000,
    change24hPercent: 25,
    volume24hUsd: 10000,
  };
  const first = scoreToken(input);
  const second = scoreToken(input);
  assert.deepEqual(first, second);
  assert.equal(first.coveragePercent, 100);
  assert.ok(first.score > 0 && first.score < 100);
});

test("token without data is not scored", () => {
  const result = scoreToken({
    top10Percent: null,
    poolScore: null,
    gtScore: null,
    mintAuthorityActive: null,
    freezeAuthorityActive: null,
    holderCount: null,
    change24hPercent: null,
    volume24hUsd: null,
  });
  assert.equal(result.score, null);
  assert.equal(result.reason, "insufficient_data");
  assert.equal(result.coveragePercent, 0);
});

test("two components are not enough for a score", () => {
  const result = scoreToken({
    top10Percent: 20,
    poolScore: null,
    gtScore: null,
    mintAuthorityActive: false,
    freezeAuthorityActive: false,
    holderCount: null,
    change24hPercent: null,
    volume24hUsd: null,
  });
  assert.equal(result.score, null);
  assert.equal(result.coveragePercent, 45);
});

test("partial data normalizes over available weight", () => {
  const result = scoreToken({
    top10Percent: 80,
    poolScore: 0,
    gtScore: null,
    mintAuthorityActive: true,
    freezeAuthorityActive: true,
    holderCount: null,
    change24hPercent: null,
    volume24hUsd: null,
  });
  assert.equal(result.score, 100);
  assert.equal(result.coveragePercent, 70);
});
