// Deterministic risk scoring. Higher means riskier. Weights are fixed here
// and documented in the README. A component with missing input data is null,
// never zero, and the final score is normalized over the weights that were
// actually available. Fewer than three available components means no score.
// Out-of-range upstream values are treated the same as missing data. A
// negative concentration or a pool score above 100 is not evidence of safety,
// so it lowers coverage instead of earning the safest component value.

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
  // Small tolerance for upstream rounding of a share that sums to 100.
  if (pct === null || pct < 0 || pct > 100.5) return null;
  // 10 percent or less in the top 10 holders scores 0, 80 percent or more
  // scores the full weight.
  return WEIGHTS.concentration * clamp01((pct - 10) / 70);
}

export function liquidityPoints(poolScore, gtScore) {
  const pool = num(poolScore);
  const gt = num(gtScore);
  // A corrupt pool score must not hide a valid GT score, and a valid pool
  // score of 0 is real evidence, never skipped as falsy.
  const quality = pool !== null && pool >= 0 && pool <= 100 ? pool
    : gt !== null && gt >= 0 && gt <= 100 ? gt : null;
  if (quality === null) return null;
  return WEIGHTS.liquidityQuality * clamp01(1 - quality / 100);
}

export function authorityPoints(mintAuthorityActive, freezeAuthorityActive) {
  const valid = (v) => v === null || v === undefined || typeof v === "boolean";
  if (!valid(mintAuthorityActive) || !valid(freezeAuthorityActive)) return null;
  if (!mintAuthorityActive && !freezeAuthorityActive &&
      mintAuthorityActive !== false && freezeAuthorityActive !== false) return null;
  let points = 0;
  if (mintAuthorityActive) points += WEIGHTS.authority / 2;
  if (freezeAuthorityActive) points += WEIGHTS.authority / 2;
  return points;
}

export function holderCountPoints(count) {
  // Defense in depth behind the audit boundary: a fractional, string,
  // negative, or unsafe-integer count is unknown, not scored evidence.
  if (typeof count !== "number" || !Number.isSafeInteger(count) || count < 0) return null;
  const n = count;
  // Log scale: 10,000 holders or more scores 0, 10 or fewer scores full.
  const ratio = (4 - Math.log10(Math.max(1, n))) / 3;
  return WEIGHTS.holderCount * clamp01(ratio);
}

export function marketPoints(change24hPercent, volume24hUsd) {
  const rawChange = num(change24hPercent);
  const rawVolume = num(volume24hUsd);
  // A token price cannot fall more than 100 percent, and volume cannot be
  // negative. Either value marks that half of the component as missing.
  const change = rawChange !== null && rawChange >= -100 ? rawChange : null;
  const volume = rawVolume !== null && rawVolume >= 0 ? rawVolume : null;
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
