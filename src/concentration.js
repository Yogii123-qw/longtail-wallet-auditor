// Holder concentration profile from the CoinGecko top holders response.
// The top-10 HHI is a partial Herfindahl-Hirschman Index: the sum of
// squared percentage shares over the returned rows only, on the usual
// 0 to 10000 scale. It is a lower bound on the full HHI because holders
// outside the returned rows are not counted, and it never changes the
// risk score. It answers a different question than the top-10 sum: one
// holder at 70 percent and ten holders at 7 percent each have the same
// top-10 sum and very different concentration.

const round2 = (x) => Math.round(x * 100) / 100;

export function concentrationLabel(top10Hhi) {
  if (top10Hhi === null) return null;
  if (top10Hhi < 1500) return "Lower";
  if (top10Hhi <= 2500) return "Moderate";
  return "High";
}

export function concentrationProfile(holders) {
  if (!Array.isArray(holders)) return null;
  const shares = holders
    .map((h) => Number(h?.percentage))
    .filter((p) => Number.isFinite(p) && p >= 0 && p <= 100)
    .sort((a, b) => b - a)
    .slice(0, 10);
  if (shares.length === 0) return null;
  const top10Hhi = Math.round(shares.reduce((acc, p) => acc + p * p, 0));
  return {
    holderRows: shares.length,
    largestPercent: round2(shares[0]),
    top3Percent: round2(shares.slice(0, 3).reduce((a, b) => a + b, 0)),
    top10Percent: round2(shares.reduce((a, b) => a + b, 0)),
    top10Hhi,
    label: concentrationLabel(top10Hhi),
    partial: true,
  };
}
