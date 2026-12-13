import { test } from "node:test";
import assert from "node:assert/strict";
import { changeAlerts, sortAlerts } from "../src/alerts.js";

const base = {
  mint: "MintA", symbol: "AAA", score: 40, holderCount: 1000,
  top10Percent: 30, priceUsd: 2,
  chain: { mintAuthority: null, freezeAuthority: null },
};

test("authority activation is critical, revocation is info", () => {
  const on = changeAlerts(base, { ...base, chain: { mintAuthority: "Auth1", freezeAuthority: null } });
  assert.equal(on.length, 1);
  assert.equal(on[0].severity, "critical");
  const off = changeAlerts(
    { ...base, chain: { mintAuthority: "Auth1", freezeAuthority: null } }, base);
  assert.equal(off[0].severity, "info");
});

test("no chain read on one side means no authority alert", () => {
  const alerts = changeAlerts({ ...base, chain: undefined },
    { ...base, chain: { mintAuthority: "Auth1", freezeAuthority: null } });
  assert.equal(alerts.length, 0);
});

test("score worsening and improvement thresholds", () => {
  assert.equal(changeAlerts(base, { ...base, score: 50 })[0].code, "score_worsened");
  assert.equal(changeAlerts(base, { ...base, score: 49.9 }).length, 0);
  assert.equal(changeAlerts(base, { ...base, score: 30 })[0].code, "score_improved");
});

test("holder drop, concentration rise, and price halving fire", () => {
  const alerts = changeAlerts(base, { ...base, holderCount: 700, top10Percent: 45, priceUsd: 0.9 });
  assert.deepEqual(alerts.map((a) => a.code).sort(),
    ["concentration_rose", "holders_dropped", "price_halved"]);
});

test("missing data on either side stays silent", () => {
  assert.equal(changeAlerts(null, base).length, 0);
  assert.equal(changeAlerts({ mint: "MintA" }, { ...base, score: 99 }).length, 0);
});

test("alerts sort critical first", () => {
  const sorted = sortAlerts([
    { mint: "B", severity: "info" }, { mint: "A", severity: "critical" },
    { mint: "C", severity: "high" },
  ]);
  assert.deepEqual(sorted.map((a) => a.severity), ["critical", "high", "info"]);
});
