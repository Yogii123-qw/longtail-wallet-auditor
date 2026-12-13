import { WEIGHTS } from "./scoring.js";

// Why-this-score drivers. The five score components were computed on the
// server but never shown, so a judge saw a number without its reasons.
// This ranks the available components by earned points, states each
// component share of the earned points and its intensity against its own
// fixed weight, and names the missing components instead of hiding them.
// Pure and deterministic: ties break by larger weight, then fixed order.
// It explains the existing score and never changes it.

export const DRIVER_LABELS = {
  concentration: "Top 10 holder concentration",
  liquidityQuality: "Pool quality",
  authority: "Mint and freeze authority",
  holderCount: "Holder count",
  market: "24 hour market movement",
};

const ORDER = Object.keys(WEIGHTS);
const round1 = (x) => Math.round(x * 10) / 10;

export function scoreDrivers(components) {
  const available = [];
  const missing = [];
  for (const key of ORDER) {
    const points = components?.[key];
    if (typeof points !== "number" || !Number.isFinite(points)) {
      missing.push({ key, label: DRIVER_LABELS[key], weight: WEIGHTS[key] });
      continue;
    }
    available.push({ key, label: DRIVER_LABELS[key], points: round1(points), weight: WEIGHTS[key] });
  }
  const earned = available.reduce((sum, d) => sum + d.points, 0);
  const drivers = available
    .map((d) => ({
      ...d,
      sharePercent: earned > 0 ? round1((d.points / earned) * 100) : null,
      intensityPercent: round1((d.points / d.weight) * 100),
    }))
    .sort(
      (a, b) =>
        b.points - a.points || b.weight - a.weight || ORDER.indexOf(a.key) - ORDER.indexOf(b.key),
    );
  return {
    drivers,
    missing,
    earnedPoints: round1(earned),
    topDriver: drivers.length > 0 && drivers[0].points > 0 ? drivers[0] : null,
  };
}

export function driverMemoLine(token) {
  const info = token.drivers ?? scoreDrivers(token.components);
  if (!info.topDriver) {
    return `- ${token.symbol ?? token.mint}: no score driver above zero` +
      (info.missing.length ? `; missing components: ${info.missing.map((m) => m.label).join(", ")}.` : ".");
  }
  const ranked = info.drivers
    .map((d) => `${d.label} ${d.points} of ${d.weight} points (${d.sharePercent}% of earned)`)
    .join("; ");
  return `- ${token.symbol ?? token.mint}: top driver ${info.topDriver.label} ` +
    `(${info.topDriver.sharePercent}% of earned points). Ranked drivers: ${ranked}.` +
    (info.missing.length ? ` Missing, not guessed: ${info.missing.map((m) => m.label).join(", ")}.` : "");
}
