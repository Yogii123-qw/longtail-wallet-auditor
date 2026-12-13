import { test } from "node:test";
import assert from "node:assert/strict";
import { scoreDrivers, driverMemoLine } from "../src/drivers.js";
import { scoreToken } from "../src/scoring.js";

test("drivers rank by earned points with share and intensity", () => {
  const info = scoreDrivers({
    concentration: 20,
    liquidityQuality: 5,
    authority: 10,
    holderCount: null,
    market: 5,
  });
  assert.deepEqual(info.drivers.map((d) => d.key), [
    "concentration",
    "authority",
    "liquidityQuality",
    "market",
  ]);
  assert.equal(info.earnedPoints, 40);
  assert.equal(info.topDriver.key, "concentration");
  assert.equal(info.topDriver.sharePercent, 50);
  assert.equal(info.topDriver.intensityPercent, 80);
  assert.deepEqual(info.missing.map((m) => m.key), ["holderCount"]);
});

test("ties break by larger weight then fixed order, deterministically", () => {
  const input = { concentration: 10, liquidityQuality: 10, authority: 10, holderCount: 10, market: 10 };
  const first = scoreDrivers(input).drivers.map((d) => d.key);
  const second = scoreDrivers(input).drivers.map((d) => d.key);
  assert.deepEqual(first, ["concentration", "liquidityQuality", "authority", "holderCount", "market"]);
  assert.deepEqual(first, second);
});

test("all-zero components have no top driver and null shares, never NaN", () => {
  const info = scoreDrivers({ concentration: 0, liquidityQuality: 0, authority: 0, holderCount: 0, market: 0 });
  assert.equal(info.topDriver, null);
  assert.equal(info.earnedPoints, 0);
  assert.ok(info.drivers.every((d) => d.sharePercent === null && d.intensityPercent === 0));
});

test("missing and non-finite components are named, not treated as zero", () => {
  const info = scoreDrivers({ concentration: Number.NaN, authority: 20 });
  assert.deepEqual(info.drivers.map((d) => d.key), ["authority"]);
  assert.equal(info.missing.length, 4);
  assert.equal(info.topDriver.sharePercent, 100);
});

test("drivers explain the real scorer output without changing the score", () => {
  const scored = scoreToken({
    top10Percent: 80,
    poolScore: 10,
    gtScore: null,
    mintAuthorityActive: true,
    freezeAuthorityActive: true,
    holderCount: 50,
    change24hPercent: 40,
    volume24hUsd: 500,
  });
  const info = scoreDrivers(scored.components);
  const earned = Object.values(scored.components).reduce((s, p) => s + p, 0);
  assert.equal(info.earnedPoints, Math.round(earned * 10) / 10);
  const shareSum = info.drivers.reduce((s, d) => s + d.sharePercent, 0);
  assert.ok(Math.abs(shareSum - 100) <= 0.5, `shares sum to ${shareSum}`);
  assert.ok(info.drivers.every((d) => d.points <= d.weight));
});

test("memo line names the top driver, ranking, and missing components", () => {
  const line = driverMemoLine({
    symbol: "TEST",
    mint: "Mint111",
    components: { concentration: 25, liquidityQuality: null, authority: 0, holderCount: 0, market: 0 },
  });
  assert.match(line, /top driver Top 10 holder concentration \(100% of earned points\)/);
  assert.match(line, /Missing, not guessed: Pool quality/);
});
