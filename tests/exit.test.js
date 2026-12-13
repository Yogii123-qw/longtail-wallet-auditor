import { test } from "node:test";
import assert from "node:assert/strict";
import { exitStress, exitBand, daysToExit, exitMemoLines } from "../src/exit.js";

const tok = (over) => ({ mint: "M1", symbol: "AAA", valueUsd: 100, reserveUsd: 100000, volume24hUsd: 50000, ...over });

test("small position next to pool is info", () => {
  const r = exitStress([tok({})]);
  assert.equal(r.counts.info, 1);
  assert.equal(r.trappedValueUsd, 0);
  assert.match(r.verdict, /small next to their pools/);
});

test("band boundaries are exact", () => {
  assert.equal(exitBand(0.01), "info");
  assert.equal(exitBand(0.0101), "watch");
  assert.equal(exitBand(0.05), "watch");
  assert.equal(exitBand(0.0501), "high");
  assert.equal(exitBand(0.2), "high");
  assert.equal(exitBand(0.2001), "critical");
  assert.equal(exitBand(null), null);
});

test("position over a fifth of reserve is critical and trapped", () => {
  const r = exitStress([tok({ valueUsd: 30000 })]);
  assert.equal(r.counts.critical, 1);
  assert.equal(r.trappedValueUsd, 30000);
  assert.equal(r.trappedSharePercent, 100);
});

test("zero volume with a real position is critical", () => {
  const r = exitStress([tok({ volume24hUsd: 0 })]);
  assert.equal(r.counts.critical, 1);
  assert.equal(r.findings[0].daysToExit, Infinity);
});

test("slow volume escalates to high past 30 days", () => {
  const r = exitStress([tok({ valueUsd: 1000, reserveUsd: 1000000, volume24hUsd: 100 })]);
  assert.equal(r.counts.high, 1);
  assert.equal(r.findings[0].daysToExit, 100);
});

test("missing reserve is unknown, never an easy exit", () => {
  const r = exitStress([tok({ reserveUsd: null })]);
  assert.equal(r.checkedCount, 0);
  assert.equal(r.unknownCount, 1);
  assert.equal(r.unknownValueUsd, 100);
  assert.match(r.verdict, /exit unknown/);
});

test("missing value is unknown and unpriced", () => {
  const r = exitStress([tok({ valueUsd: null })]);
  assert.equal(r.unknownCount, 1);
  assert.equal(r.pricedValueUsd, 0);
  assert.equal(r.trappedSharePercent, null);
});

test("zero reserve is unknown, not division by zero", () => {
  const r = exitStress([tok({ reserveUsd: 0 })]);
  assert.equal(r.unknownCount, 1);
  assert.equal(r.findings.length, 0);
});

test("daysToExit math and edges", () => {
  assert.equal(daysToExit(1000, 1000), 10);
  assert.equal(daysToExit(0, 0), 0);
  assert.equal(daysToExit(5, 0), Infinity);
  assert.equal(daysToExit(null, 5), null);
  assert.equal(daysToExit(5, null), null);
});

test("findings sort critical first then value descending", () => {
  const r = exitStress([
    tok({ mint: "A", valueUsd: 6000 }),
    tok({ mint: "B", valueUsd: 40000 }),
    tok({ mint: "C", valueUsd: 25000 }),
  ]);
  assert.deepEqual(r.findings.map((f) => f.mint), ["B", "C", "A"]);
});

test("trapped share mixes trapped and free value", () => {
  const r = exitStress([tok({ mint: "A", valueUsd: 10000 }), tok({ mint: "B", valueUsd: 100 })]);
  assert.equal(r.trappedValueUsd, 10000);
  assert.equal(r.trappedSharePercent, 99);
});

test("empty wallet is unknown verdict, no crash", () => {
  const r = exitStress([]);
  assert.equal(r.checkedCount, 0);
  assert.match(r.verdict, /exit unknown/);
});

test("memo lines carry verdict, unknowns, flagged only", () => {
  const r = exitStress([tok({ mint: "A", valueUsd: 30000 }), tok({ mint: "B" }), tok({ mint: "C", reserveUsd: null })]);
  const text = exitMemoLines(r).join("\n");
  assert.match(text, /Exit-liquidity stress/);
  assert.match(text, /1 unknown/);
  assert.match(text, /\[critical\] AAA/);
  assert.equal((text.match(/^- \[/gm) || []).length, 1);
});

test("deterministic: same input, same output", () => {
  const input = [tok({ valueUsd: 12345, volume24hUsd: 777 })];
  assert.deepEqual(exitStress(input), exitStress(input));
});

import { holderCliff } from "../src/exit.js";

test("holder cliff values top-10 share against pool reserve", () => {
  // Hand-derived: 40 percent of 1,000,000 market cap is 400,000 USD,
  // which is 20 times a 20,000 USD reserve, so the band is critical.
  assert.deepEqual(
    holderCliff({ top10Percent: 40, marketCapUsd: 1000000, reserveUsd: 20000 }),
    { top10ValueUsd: 400000, reserveMultiple: 20, band: "critical" },
  );
  assert.equal(
    holderCliff({ top10Percent: 5, marketCapUsd: 100000, reserveUsd: 100000 }).band,
    "info",
  );
});

test("holder cliff refuses missing or out-of-range data", () => {
  assert.equal(holderCliff({ top10Percent: null, marketCapUsd: 1, reserveUsd: 1 }), null);
  assert.equal(holderCliff({ top10Percent: 140, marketCapUsd: 1, reserveUsd: 1 }), null);
  assert.equal(holderCliff({ top10Percent: 10, marketCapUsd: 1, reserveUsd: 0 }), null);
  assert.equal(holderCliff(), null);
});

import { cliffMemoLines } from "../src/exit.js";

test("cliff memo flags non-info tokens sorted by reserve multiple", () => {
  const lines = cliffMemoLines([
    { mint: "M1", symbol: "AAA", reserveUsd: 20000, holderCliff: { top10ValueUsd: 400000, reserveMultiple: 20, band: "critical" } },
    { mint: "M2", symbol: "BBB", reserveUsd: 100000, holderCliff: { top10ValueUsd: 5000, reserveMultiple: 0.05, band: "info" } },
    { mint: "M3", symbol: "CCC", reserveUsd: null, holderCliff: null },
  ]);
  const text = lines.join("\n");
  assert.match(text, /1 flagged token\(s\), 1 unknown/);
  assert.match(text, /\[critical\] AAA: top-10 holders control \$400000, 20 times the \$20000 pool reserve/);
  assert.doesNotMatch(text, /BBB/);
});

test("cliff memo with no findings says so plainly", () => {
  const text = cliffMemoLines([]).join("\n");
  assert.match(text, /0 flagged token\(s\), 0 unknown/);
  assert.match(text, /No holder cliff findings/);
});

import { cliffAggregate } from "../src/exit.js";

test("cliff aggregate sums measured tokens and counts unknown", () => {
  // Hand-derived: 400000 + 5000 = 405000 top-10 value over
  // 20000 + 100000 = 120000 summed reserve gives 3.38 times.
  const agg = cliffAggregate([
    { mint: "M1", symbol: "AAA", reserveUsd: 20000, holderCliff: { top10ValueUsd: 400000, reserveMultiple: 20, band: "critical" } },
    { mint: "M2", symbol: "BBB", reserveUsd: 100000, holderCliff: { top10ValueUsd: 5000, reserveMultiple: 0.05, band: "info" } },
    { mint: "M3", symbol: "CCC", reserveUsd: null, holderCliff: null },
  ]);
  assert.equal(agg.knownCount, 2);
  assert.equal(agg.unknownCount, 1);
  assert.equal(agg.flaggedCount, 1);
  assert.equal(agg.totalTop10ValueUsd, 405000);
  assert.equal(agg.totalReserveUsd, 120000);
  assert.equal(agg.aggregateMultiple, 3.38);
  assert.equal(agg.worst.symbol, "AAA");
  assert.equal(agg.bandCounts.critical, 1);
});

test("cliff aggregate with no measured token stays null, never zero risk", () => {
  const agg = cliffAggregate([{ mint: "M3", reserveUsd: null, holderCliff: null }]);
  assert.equal(agg.aggregateMultiple, null);
  assert.equal(agg.totalTop10ValueUsd, null);
  assert.equal(agg.unknownCount, 1);
  assert.equal(agg.worst, null);
  assert.equal(cliffAggregate([]).unknownCount, 0);
});
