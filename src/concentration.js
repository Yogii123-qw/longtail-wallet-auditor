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

// Fail-closed holder-share validation shared by the audit and the profile.
// A share is a percentage of one supply, so each row must read 0 to 100 and
// the largest ten cannot sum past 100 (0.5 tolerance for upstream rounding,
// the same tolerance scoring uses). Corrupt rows are not filtered out and
// impossible sums are not clamped: either would invent a concentration the
// data does not support. The whole reading becomes unknown instead. A
// repeated holder address would double count one holder, so it also fails.
export function validatedHolderShares(holders) {
  if (!Array.isArray(holders) || holders.length === 0) return null;
  const seen = new Set();
  const shares = [];
  for (const h of holders) {
    const raw = h?.percentage;
    if (raw === null || raw === undefined || raw === "") return null;
    const pct = Number(raw);
    if (!Number.isFinite(pct) || pct < 0 || pct > 100) return null;
    const address = typeof h?.address === "string" ? h.address : null;
    if (address) {
      if (/[\u0000-\u001f\u007f]/.test(address) || seen.has(address)) return null;
      seen.add(address);
    }
    shares.push(pct);
  }
  const top10 = shares.sort((a, b) => b - a).slice(0, 10);
  if (top10.reduce((a, p) => a + p, 0) > 100.5) return null;
  return top10;
}

export function concentrationProfile(holders) {
  const shares = validatedHolderShares(holders);
  if (!shares) return null;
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
