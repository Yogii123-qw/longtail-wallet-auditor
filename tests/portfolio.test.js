import test from "node:test";
import assert from "node:assert/strict";
import { portfolioSummary, priorityQueue } from "../src/portfolio.js";
const T = [
 { mint:"A", symbol:"AAA", score:80, band:"Severe", valueUsd:100, top10Percent:70, concentration:{label:"High",top10Hhi:4000}, chain:{mintAuthority:"x",freezeAuthority:null}, flags:[] },
 { mint:"B", symbol:"BBB", score:20, band:"Lower", valueUsd:300, top10Percent:5, concentration:{label:"Lower",top10Hhi:100}, chain:{mintAuthority:null,freezeAuthority:null}, flags:[] },
 { mint:"C", symbol:null, score:null, band:"Not scored", valueUsd:null, chain:null, flags:[] },
];
test("portfolio rollup counts bands, authority, value at risk", () => {
  const s = portfolioSummary(T);
  assert.equal(s.bandCounts.Severe,1); assert.equal(s.activeMintAuthorityCount,1);
  assert.equal(s.authorityUnknownCount,1); assert.equal(s.totalValueUsd,400);
  assert.equal(s.highRiskValueUsd,100); assert.equal(s.valueWeightedRisk,35);
  assert.equal(s.valueCoveragePercent,66.7);
});
test("missing values stay null, never estimated", () => {
  const s = portfolioSummary([{mint:"C",score:null,band:"Not scored",valueUsd:null,chain:null}]);
  assert.equal(s.totalValueUsd,null); assert.equal(s.valueWeightedRisk,null); assert.equal(s.highRiskValueUsd,null);
});
test("priority queue orders authority plus severe first with reasons", () => {
  const q = priorityQueue(T);
  assert.equal(q[0].mint,"A"); assert.ok(q[0].reasons.some(r=>r.includes("mint authority")));
  assert.ok(q.some(r=>r.mint==="C")); assert.ok(!q.some(r=>r.mint==="B"));
});
test("empty wallet rollup is honest zeros", () => {
  const s = portfolioSummary([]); assert.equal(s.auditedCount,0); assert.equal(s.totalValueUsd,null);
  assert.deepEqual(priorityQueue([]),[]);
});
