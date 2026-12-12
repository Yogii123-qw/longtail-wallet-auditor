// Deterministic risk scoring. Higher means riskier. Weights are fixed here
// and documented in the README. A component with missing input data is null,
// never zero, and the final score is normalized over the weights that were
// actually available. Fewer than three available components means no score.

export const WEIGHTS = {
  concentration: 25,
  liquidityQuality: 25,
  authority: 20,
  holderCount: 15,
  market: 15,
};

const clamp01 = (x) => Math.min(1, Math.max(0, x));
const num = (x) => {
  if (x === null || x === undefined || x === "") return null;
  const n = Number(x);
  return Number.isFinite(n) ? n : null;
};

export function concentrationPoints(top10Percent) {
  const pct = num(top10Percent);
  if (pct === null) return null;
  // 10 percent or less in the top 10 holders scores 0, 80 percent or more
  // scores the full weight.
  return WEIGHTS.concentration * clamp01((pct - 10) / 70);
}

export function liquidityPoints(poolScore, gtScore) {
  const pool = num(poolScore);
  const gt = num(gtScore);
  const quality = pool !== null ? pool : gt;
  if (quality === null) return null;
  return WEIGHTS.liquidityQuality * clamp01(1 - quality / 100);
}

export function authorityPoints(mintAuthorityActive, freezeAuthorityActive) {
  if (mintAuthorityActive === null && freezeAuthorityActive === null) return null;
  let points = 0;
  if (mintAuthorityActive) points += WEIGHTS.authority / 2;
  if (freezeAuthorityActive) points += WEIGHTS.authority / 2;
  return points;
}

export function holderCountPoints(count) {
  const n = num(count);
  if (n === null) return null;
  // Log scale: 10,000 holders or more scores 0, 10 or fewer scores full.
  const ratio = (4 - Math.log10(Math.max(1, n))) / 3;
  return WEIGHTS.holderCount * clamp01(ratio);
}

export function marketPoints(change24hPercent, volume24hUsd) {
  const change = num(change24hPercent);
  const volume = num(volume24hUsd);
  if (change === null && volume === null) return null;
  const half = WEIGHTS.market / 2;
  let points = 0;
  let available = 0;
  if (change !== null) {
    points += half * clamp01(Math.abs(change) / 50);
    available += half;
  }
  if (volume !== null) {
    // Log scale: 1,000,000 USD daily volume or more scores 0, 100 or less full.
    const ratio = (6 - Math.log10(Math.max(1, volume))) / 4;
    points += half * clamp01(ratio);
    available += half;
  }
  return (points / available) * WEIGHTS.market;
}

export function riskBand(score) {
  if (score === null) return "Not scored";
  if (score < 25) return "Lower";
  if (score < 50) return "Moderate";
  if (score < 75) return "High";
  return "Severe";
}

export function scoreToken(input) {
  const components = {
    concentration: concentrationPoints(input.top10Percent),
    liquidityQuality: liquidityPoints(input.poolScore, input.gtScore),
    authority: authorityPoints(input.mintAuthorityActive, input.freezeAuthorityActive),
    holderCount: holderCountPoints(input.holderCount),
    market: marketPoints(input.change24hPercent, input.volume24hUsd),
  };
  let earned = 0;
  let availableWeight = 0;
  let availableCount = 0;
  for (const [key, points] of Object.entries(components)) {
    if (points === null) continue;
    earned += points;
    availableWeight += WEIGHTS[key];
    availableCount += 1;
  }
  const coveragePercent = availableWeight;
  if (availableCount < 3) {
    return {
      score: null,
      band: "Not scored",
      reason: "insufficient_data",
      components,
      coveragePercent,
      availableCount,
    };
  }
  const score = Math.round((earned / availableWeight) * 1000) / 10;
  return {
    score,
    band: riskBand(score),
    reason: null,
    components,
    coveragePercent,
    availableCount,
  };
}
