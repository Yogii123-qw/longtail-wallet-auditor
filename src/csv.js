// Ranked token CSV export. One row per audited token, in audit rank
// order, so a holder can triage the result in a spreadsheet without
// retyping figures from the page. Token names and symbols are source
// metadata and can be hostile, so string cells are guarded against
// spreadsheet formula injection and quoted per RFC 4180.

export const CSV_HEADER = [
  "rank",
  "mint",
  "symbol",
  "name",
  "score",
  "band",
  "coverage_percent",
  "value_usd",
  "price_usd",
  "change_24h_percent",
  "volume_24h_usd",
  "market_cap_usd",
  "reserve_usd",
  "ui_amount",
  "holders",
  "top10_percent",
  "largest_holder_percent",
  "top3_percent",
  "top10_hhi_partial",
  "holder_cliff_top10_value_usd",
  "holder_cliff_reserve_multiple",
  "holder_cliff_band",
  "gt_score",
  "mint_authority",
  "freeze_authority",
  "flags",
];

function cell(value) {
  if (value === null || value === undefined) return "";
  if (typeof value === "number") {
    return Number.isFinite(value) ? String(value) : "";
  }
  let text = String(value);
  // A leading =, +, -, @, tab, or carriage return can be read as a
  // formula by spreadsheet programs. Prefixing a single quote keeps
  // the cell as text. Numbers never reach this branch, so a real
  // negative figure is not altered.
  if (/^[=+\-@\t\r]/.test(text)) text = "'" + text;
  if (/[",\n\r]/.test(text) || text !== text.trim()) {
    return '"' + text.replaceAll('"', '""') + '"';
  }
  return text;
}

function authorityState(token, field) {
  if (!token.chain) return "unknown";
  return token.chain[field] ? "active" : "revoked";
}

export function buildCsv(result) {
  const rows = [CSV_HEADER.join(",")];
  const tokens = result?.tokens ?? [];
  tokens.forEach((token, index) => {
    rows.push(
      [
        index + 1,
        token.mint,
        token.symbol,
        token.name,
        token.score,
        token.band,
        token.coveragePercent,
        token.valueUsd,
        token.priceUsd,
        token.change24hPercent,
        token.volume24hUsd,
        token.marketCapUsd,
        token.reserveUsd,
        token.uiAmount,
        token.holderCount,
        token.top10Percent,
        token.concentration?.largestPercent,
        token.concentration?.top3Percent,
        token.concentration?.top10Hhi,
        token.holderCliff?.top10ValueUsd,
        token.holderCliff?.reserveMultiple,
        token.holderCliff?.band,
        token.gtScore,
        authorityState(token, "mintAuthority"),
        authorityState(token, "freezeAuthority"),
        (token.flags ?? []).join("; "),
      ]
        .map(cell)
        .join(","),
    );
  });
  return rows.join("\n") + "\n";
}
