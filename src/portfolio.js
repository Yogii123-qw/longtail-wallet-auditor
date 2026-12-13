// Wallet-level rollup and deterministic check-first queue. Derived only from
// measured token fields; missing values stay null and are counted, never
// estimated. The queue orders what to inspect first, it is not trade advice.
import { cliffAggregate } from "./exit.js";
const round = (n, d = 2) => Math.round(n * 10 ** d) / 10 ** d;
export function portfolioSummary(tokens = []) {
  const scored = tokens.filter((t) => t.score !== null && t.score !== undefined);
  const valued = tokens.filter((t) => typeof t.valueUsd === "number");
  const valuedScored = valued.filter((t) => t.score !== null && t.score !== undefined);
  const totalValueUsd = valued.length ? round(valued.reduce((a, t) => a + t.valueUsd, 0)) : null;
  const valueAtRisk = (min) => {
    const rows = valuedScored.filter((t) => t.score >= min);
    return rows.length || valuedScored.length ? round(rows.reduce((a, t) => a + t.valueUsd, 0)) : null;
  };
  const weighted = valuedScored.reduce((a, t) => a + t.valueUsd, 0);
  return {
    auditedCount: tokens.length,
    scoredCount: scored.length,
    unscoredCount: tokens.length - scored.length,
    bandCounts: {
      Severe: tokens.filter((t) => t.band === "Severe").length,
      High: tokens.filter((t) => t.band === "High").length,
      Moderate: tokens.filter((t) => t.band === "Moderate").length,
      Lower: tokens.filter((t) => t.band === "Lower").length,
      notScored: tokens.filter((t) => t.score === null || t.score === undefined).length,
    },
    activeMintAuthorityCount: tokens.filter((t) => t.chain?.mintAuthority).length,
    activeFreezeAuthorityCount: tokens.filter((t) => t.chain?.freezeAuthority).length,
    authorityUnknownCount: tokens.filter((t) => !t.chain).length,
    concentratedCount: tokens.filter((t) => t.concentration?.label === "High").length,
    totalValueUsd,
    valuedCount: valued.length,
    valueCoveragePercent: tokens.length ? round((valued.length / tokens.length) * 100, 1) : null,
    valueWeightedRisk: weighted > 0 ? round(valuedScored.reduce((a, t) => a + t.valueUsd * t.score, 0) / weighted, 1) : null,
    highRiskValueUsd: valueAtRisk(50),
    severeRiskValueUsd: valueAtRisk(75),
    holderCliff: cliffAggregate(tokens),
  };
}
export function priorityQueue(tokens = [], limit = 5) {
  return tokens.map((t) => {
    const reasons = [];
    if (t.chain?.mintAuthority) reasons.push("mint authority active on chain");
    if (t.chain?.freezeAuthority) reasons.push("freeze authority active on chain");
    if (t.concentration?.label === "High") reasons.push(`holder concentration high (partial top-10 HHI ${t.concentration.top10Hhi})`);
    if (typeof t.top10Percent === "number" && t.top10Percent >= 50) reasons.push(`top 10 holders hold ${round(t.top10Percent)} percent`);
    if (t.flags?.length) reasons.push(...t.flags);
    if (t.score === null || t.score === undefined) reasons.push("not scored, data coverage too low to rank");
    const urgency = (t.score ?? 40) + (t.chain?.mintAuthority ? 10 : 0) + (t.chain?.freezeAuthority ? 10 : 0);
    return { mint: t.mint, symbol: t.symbol ?? null, score: t.score ?? null, band: t.band, valueUsd: t.valueUsd ?? null, urgency: round(urgency, 1), reasons };
  }).filter((r) => r.reasons.length).sort((a, b) => b.urgency - a.urgency || (b.valueUsd ?? 0) - (a.valueUsd ?? 0)).slice(0, limit);
}
