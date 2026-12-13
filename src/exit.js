// Exit-liquidity stress: can this wallet actually leave its positions?
//
// Pure and deterministic: no network, clock, or randomness. Inputs are the
// token rows the auditor already produces from CoinGecko onchain data
// (valueUsd, reserveUsd from total_reserve_in_usd, volume24hUsd). The fixed
// risk score grades token quality; this answers a different question a
// holder asks before signing anything: how large is my position next to the
// pool that would have to absorb it, and how many days of normal volume
// would an orderly exit take at a 10 percent participation rate?
//
// Missing reserve or value data is counted unknown and never guessed, so a
// failed CoinGecko read cannot masquerade as an easy exit. This module sits
// beside the risk score and does not change its fixed weights.

const SEVERITY_RANK = { critical: 0, high: 1, watch: 2, info: 3 };
export const PARTICIPATION_RATE = 0.1;

function num(x) {
  return typeof x === "number" && Number.isFinite(x) ? x : null;
}

export function exitBand(exitRatio) {
  // Position size as a share of total pool reserve.
  if (exitRatio === null) return null;
  if (exitRatio > 0.2) return "critical";
  if (exitRatio > 0.05) return "high";
  if (exitRatio > 0.01) return "watch";
  return "info";
}

// Holder cliff: the dollar value the top 10 holders control (market cap
// times their share) next to the pool reserve that would have to absorb
// a coordinated exit. Both inputs are already fetched from CoinGecko.
// Missing or out-of-range data returns null, never a guessed multiple.
export function holderCliff({ top10Percent, marketCapUsd, reserveUsd } = {}) {
  const share = num(top10Percent);
  const mcap = num(marketCapUsd);
  const reserve = num(reserveUsd);
  if (share === null || mcap === null || reserve === null) return null;
  if (share < 0 || share > 100 || mcap < 0 || reserve <= 0) return null;
  const top10ValueUsd = Math.round((mcap * share) / 100);
  const reserveMultiple = Math.round((top10ValueUsd / reserve) * 100) / 100;
  const band =
    reserveMultiple >= 20 ? "critical" : reserveMultiple >= 5 ? "high" : reserveMultiple >= 1 ? "watch" : "info";
  return { top10ValueUsd, reserveMultiple, band };
}

export function daysToExit(valueUsd, volume24hUsd) {
  const value = num(valueUsd);
  const volume = num(volume24hUsd);
  if (value === null || volume === null) return null;
  if (value <= 0) return 0;
  if (volume <= 0) return Infinity;
  return value / (PARTICIPATION_RATE * volume);
}

function tokenFinding(token) {
  const value = num(token.valueUsd);
  const reserve = num(token.reserveUsd);
  if (value === null || reserve === null || reserve <= 0) return null;
  const exitRatio = value / reserve;
  const days = daysToExit(value, token.volume24hUsd);
  let severity = exitBand(exitRatio);
  const reasons = [
    `position is ${(exitRatio * 100).toFixed(2)} percent of pool reserve ` +
      `($${Math.round(value)} of $${Math.round(reserve)})`,
  ];
  if (days === Infinity) {
    severity = "critical";
    reasons.push("no 24h volume recorded, no visible exit market");
  } else if (days !== null && days > 30) {
    if (SEVERITY_RANK[severity] > SEVERITY_RANK.high) severity = "high";
    reasons.push(`orderly exit at 10 percent of daily volume takes about ${Math.ceil(days)} days`);
  } else if (days !== null && days > 7) {
    if (SEVERITY_RANK[severity] > SEVERITY_RANK.watch) severity = "watch";
    reasons.push(`orderly exit at 10 percent of daily volume takes about ${Math.ceil(days)} days`);
  }
  return {
    mint: token.mint,
    symbol: token.symbol ?? null,
    severity,
    valueUsd: value,
    reserveUsd: reserve,
    exitRatio: Math.round(exitRatio * 10000) / 10000,
    daysToExit: days === null || days === Infinity ? days : Math.round(days * 10) / 10,
    detail: reasons.join("; "),
  };
}

export function exitStress(tokens = []) {
  const findings = [];
  let checkedCount = 0;
  let unknownCount = 0;
  let pricedValueUsd = 0;
  let trappedValueUsd = 0;
  let unknownValueUsd = 0;

  for (const token of tokens ?? []) {
    const value = num(token.valueUsd);
    if (value !== null && value > 0) pricedValueUsd += value;
    const finding = tokenFinding(token);
    if (!finding) {
      unknownCount += 1;
      if (value !== null && value > 0) unknownValueUsd += value;
      continue;
    }
    checkedCount += 1;
    if (finding.severity === "critical" || finding.severity === "high") {
      trappedValueUsd += Math.max(0, finding.valueUsd);
    }
    findings.push(finding);
  }

  findings.sort(
    (a, b) =>
      SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] ||
      b.valueUsd - a.valueUsd ||
      String(a.mint).localeCompare(String(b.mint)),
  );
  const counts = { critical: 0, high: 0, watch: 0, info: 0 };
  for (const f of findings) counts[f.severity] += 1;
  const trappedShare =
    pricedValueUsd > 0 ? Math.round((trappedValueUsd / pricedValueUsd) * 1000) / 10 : null;

  return {
    checkedCount,
    unknownCount,
    counts,
    pricedValueUsd: Math.round(pricedValueUsd),
    trappedValueUsd: Math.round(trappedValueUsd),
    unknownValueUsd: Math.round(unknownValueUsd),
    trappedSharePercent: trappedShare,
    verdict:
      counts.critical > 0
        ? "trapped positions present: exit would move the pool or has no market"
        : counts.high > 0
          ? "heavy positions present: plan exits in tranches"
          : counts.watch > 0
            ? "exits look orderly with minor size pressure"
            : checkedCount > 0
              ? "all checked positions are small next to their pools"
              : "exit unknown: no token had value and reserve data",
    findings,
  };
}

export function exitMemoLines(report) {
  const lines = [
    "## Exit-liquidity stress",
    "",
    `Checked ${report.checkedCount} token(s) with value and reserve data; ` +
      `${report.unknownCount} unknown (missing data, not guessed). ` +
      `Trapped value $${report.trappedValueUsd} of $${report.pricedValueUsd} priced` +
      (report.trappedSharePercent === null ? "" : ` (${report.trappedSharePercent} percent)`) +
      `. Verdict: ${report.verdict}.`,
    "",
  ];
  const flagged = report.findings.filter((f) => f.severity !== "info");
  if (!flagged.length) {
    lines.push("No exit pressure findings.", "");
    return lines;
  }
  for (const f of flagged) {
    lines.push(`- [${f.severity}] ${f.symbol ?? f.mint}: ${f.detail}`);
  }
  lines.push("");
  return lines;
}

// Memo section for the holder cliff, flagged tokens only. Tokens without
// a cliff figure are counted unknown, never silently dropped, so a
// missing CoinGecko read cannot read as a clean holder base.
export function cliffMemoLines(tokens = []) {
  const rows = tokens ?? [];
  const unknownCount = rows.filter((t) => !t.holderCliff).length;
  const flagged = rows
    .filter((t) => t.holderCliff && t.holderCliff.band !== "info")
    .sort((a, b) => b.holderCliff.reserveMultiple - a.holderCliff.reserveMultiple);
  const lines = [
    "## Holder cliff",
    "",
    "Top-10 holder value (market cap times top-10 share) next to the pool " +
      "reserve that would have to absorb a coordinated exit. " +
      `${flagged.length} flagged token(s), ${unknownCount} unknown ` +
      "(missing market cap, share, or reserve data, not guessed).",
    "",
  ];
  if (!flagged.length) {
    lines.push("No holder cliff findings.", "");
    return lines;
  }
  for (const t of flagged) {
    lines.push(
      `- [${t.holderCliff.band}] ${t.symbol ?? t.mint}: top-10 holders control ` +
        `$${t.holderCliff.top10ValueUsd}, ${t.holderCliff.reserveMultiple} times ` +
        `the $${Math.round(t.reserveUsd)} pool reserve.`,
    );
  }
  lines.push("");
  return lines;
}

// Wallet-level holder-cliff aggregate: one figure a judge can read for the
// whole wallet. Sums only tokens with a measured cliff and reserve; the
// rest are counted unknown, never folded in as zero risk. The aggregate
// multiple is total top-10 value over total pool reserve across those
// measured tokens, stated as a sum across pools, not a single pool.
export function cliffAggregate(tokens = []) {
  const rows = tokens ?? [];
  const known = rows.filter(
    (t) => t.holderCliff && typeof t.reserveUsd === "number" && t.reserveUsd > 0,
  );
  const bandCounts = { critical: 0, high: 0, watch: 0, info: 0 };
  for (const t of known) {
    if (t.holderCliff.band in bandCounts) bandCounts[t.holderCliff.band] += 1;
  }
  const totalTop10ValueUsd = known.length
    ? Math.round(known.reduce((a, t) => a + t.holderCliff.top10ValueUsd, 0))
    : null;
  const totalReserveUsd = known.length
    ? Math.round(known.reduce((a, t) => a + t.reserveUsd, 0))
    : null;
  const worst = known.length
    ? [...known].sort(
        (a, b) =>
          b.holderCliff.reserveMultiple - a.holderCliff.reserveMultiple ||
          String(a.mint).localeCompare(String(b.mint)),
      )[0]
    : null;
  return {
    knownCount: known.length,
    unknownCount: rows.length - known.length,
    flaggedCount: known.filter((t) => t.holderCliff.band !== "info").length,
    bandCounts,
    totalTop10ValueUsd,
    totalReserveUsd,
    aggregateMultiple:
      totalTop10ValueUsd !== null && totalReserveUsd > 0
        ? Math.round((totalTop10ValueUsd / totalReserveUsd) * 100) / 100
        : null,
    worst: worst
      ? {
          mint: worst.mint,
          symbol: worst.symbol ?? null,
          reserveMultiple: worst.holderCliff.reserveMultiple,
          band: worst.holderCliff.band,
        }
      : null,
  };
}
