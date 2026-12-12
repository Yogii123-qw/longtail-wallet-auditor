// Deterministic markdown memo. Every figure comes from the audit result,
// which carries endpoint, timestamp, and hash evidence per source response.

const fmt = (value, digits = 4) => {
  if (value === null || value === undefined) return "not available";
  if (typeof value !== "number") return String(value);
  return Number(value.toFixed(digits)).toString();
};

export function buildMemo(result) {
  const lines = [];
  lines.push("# Wallet health audit memo");
  lines.push("");
  lines.push(`Wallet: ${result.wallet}`);
  lines.push(`Audit finished (UTC): ${result.finishedAt}`);
  lines.push(
    result.coingeckoConnected
      ? "CoinGecko data: connected. Data by Coingecko API."
      : "CoinGecko data: not connected on this server. Market figures are absent, not estimated.",
  );
  lines.push(`SOL balance: ${fmt(result.solBalance, 9)} SOL`);
  lines.push(
    `Token accounts read: ${result.tokenAccountCount}. Nonzero mints: ${result.nonzeroMintCount}. ` +
      `Audited in full: ${result.auditedCount}. Skipped by the 25 token cap: ${result.skippedCount}.`,
  );
  lines.push("");
  lines.push("## Tokens by risk score");
  lines.push("");
  if (result.tokens.length === 0) {
    lines.push("No nonzero token balances were found for this wallet.");
  } else {
    lines.push("| Token | Mint | Balance | Value USD | Risk score | Band | Data coverage |");
    lines.push("|---|---|---:|---:|---:|---|---:|");
    for (const token of result.tokens) {
      const label = token.symbol ? `${token.symbol}` : "unknown symbol";
      lines.push(
        `| ${label} | ${token.mint} | ${fmt(token.uiAmount, 6)} | ${fmt(token.valueUsd, 2)} | ` +
          `${token.score === null ? "not scored" : fmt(token.score, 1)} | ${token.band} | ${token.coveragePercent}% |`,
      );
    }
  }
  lines.push("");
  lines.push("## Evidence");
  lines.push("");
  const seen = new Set();
  const allEvidence = [...(result.walletEvidence ?? [])];
  for (const token of result.tokens) allEvidence.push(...token.evidence);
  for (const ev of allEvidence) {
    const key = `${ev.source}|${ev.endpoint}|${ev.sha256}`;
    if (seen.has(key)) continue;
    seen.add(key);
    lines.push(
      `- ${ev.source} ${ev.endpoint}, fetched ${ev.fetchedAt}, HTTP ${ev.status}` +
        `${ev.cached ? ", served from cache" : ""}, sha256 ${ev.sha256}`,
    );
  }
  lines.push("");
  lines.push("## Limits");
  lines.push("");
  lines.push(
    "The risk score is a transparent heuristic over holder concentration, pool quality, " +
      "mint and freeze authority, holder count, and 24 hour market movement. It is not a " +
      "safety guarantee and not financial advice. Holder data from CoinGecko is beta data. " +
      "Token names and symbols are source metadata, not proof of authenticity. " +
      "This tool never connects a wallet, signs, or moves funds.",
  );
  lines.push("");
  return lines.join("\n");
}
