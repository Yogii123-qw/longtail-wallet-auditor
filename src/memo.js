import { driftMemoLines } from "./drift.js";
import { exitMemoLines, cliffMemoLines } from "./exit.js";
import { groundedMemoLines } from "./grounded.js";
import { driverMemoLine } from "./drivers.js";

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
      ? "CoinGecko data: connected. Data by CoinGecko API."
      : "CoinGecko data: not connected on this server. Market figures are absent, not estimated.",
  );
  lines.push(`SOL balance: ${fmt(result.solBalance, 9)} SOL`);
  lines.push(
    `Token accounts read: ${result.tokenAccountCount}. Nonzero mints: ${result.nonzeroMintCount}. ` +
      `Audited in full: ${result.auditedCount}. Skipped by the 25 token cap: ${result.skippedCount}.`,
  );
  if (result.portfolio) {
    const pf = result.portfolio;
    lines.push("");
    lines.push("## Wallet rollup");
    lines.push("");
    lines.push(`Bands: Severe ${pf.bandCounts.Severe}, High ${pf.bandCounts.High}, Moderate ${pf.bandCounts.Moderate}, Lower ${pf.bandCounts.Lower}, not scored ${pf.bandCounts.notScored}. Active mint authority on ${pf.activeMintAuthorityCount} audited mints, active freeze authority on ${pf.activeFreezeAuthorityCount}, authority unknown on ${pf.authorityUnknownCount}. High holder concentration on ${pf.concentratedCount}.`);
    if (pf.holderCliff) {
      const hc = pf.holderCliff;
      lines.push(
        hc.aggregateMultiple === null
          ? `Holder cliff aggregate: not available, ${hc.unknownCount} token(s) unknown (missing market cap, share, or reserve data, not guessed).`
          : `Holder cliff aggregate: top-10 holders control $${hc.totalTop10ValueUsd} across ${hc.knownCount} measured token(s), ${hc.aggregateMultiple} times the $${hc.totalReserveUsd} summed pool reserve; ${hc.flaggedCount} flagged, ${hc.unknownCount} unknown. Worst: ${hc.worst.symbol ?? hc.worst.mint} at ${hc.worst.reserveMultiple} times reserve (${hc.worst.band}).`,
      );
    }
    lines.push(pf.totalValueUsd === null ? "Priced value: not available, no token carried a CoinGecko price." : `Priced value of audited tokens: ${fmt(pf.totalValueUsd, 2)} USD over ${pf.valuedCount} priced tokens (${pf.valueCoveragePercent}% of audited). Value weighted risk ${fmt(pf.valueWeightedRisk, 1)}. Value in tokens scoring 50 or more: ${fmt(pf.highRiskValueUsd, 2)} USD. Value in tokens scoring 75 or more: ${fmt(pf.severeRiskValueUsd, 2)} USD.`);
  }
  if (result.priorityQueue?.length) {
    lines.push("");
    lines.push("## Check first queue");
    lines.push("");
    lines.push("Ordered by measured urgency (score plus active authority). Inspection order only, not trade advice.");
    lines.push("");
    for (const q of result.priorityQueue) lines.push(`- ${q.symbol ?? q.mint}: score ${q.score === null ? "not scored" : fmt(q.score, 1)}, ${q.reasons.join("; ")}.`);
  }
  if (result.drift) lines.push("", ...driftMemoLines(result.drift));
  if (result.exit) lines.push("", ...exitMemoLines(result.exit));
  if (result.tokens?.length) lines.push("", ...cliffMemoLines(result.tokens));
  if (result.grounded) lines.push("", ...groundedMemoLines(result.grounded));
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
  if (result.tokens.length > 0) {
    lines.push("");
    lines.push("## Why each score");
    lines.push("");
    lines.push("Each token score is explained by its five fixed components, ranked by earned points with the share of earned points. Missing components are named and were not guessed. The ranking explains the score and does not change it.");
    lines.push("");
    for (const token of result.tokens) lines.push(driverMemoLine(token));
  }
  const profiled = result.tokens.filter((t) => t.concentration);
  if (profiled.length > 0) {
    lines.push("");
    lines.push("## Holder concentration profile");
    lines.push("");
    lines.push("Top-10 HHI is a partial Herfindahl-Hirschman Index over the returned top holder rows only, so it is a lower bound on full concentration. It does not change the risk score.");
    lines.push("");
    for (const token of profiled) {
      const c = token.concentration;
      lines.push(`- ${token.symbol ?? token.mint}: largest holder ${fmt(c.largestPercent, 2)} percent, top 3 ${fmt(c.top3Percent, 2)} percent, top 10 ${fmt(c.top10Percent, 2)} percent, top-10 HHI ${c.top10Hhi} (${c.label}).`);
    }
  }
  if (result.diff?.alerts?.length > 0) {
    lines.push("");
    lines.push("## Change alerts against the imported snapshot");
    lines.push("");
    for (const alert of result.diff.alerts) {
      lines.push(`- [${alert.severity}] ${alert.symbol ?? alert.mint}: ${alert.message}`);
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
  if (result.evidenceManifest) {
    lines.push("");
    lines.push("## Evidence manifest");
    lines.push("");
    lines.push(
      `Algorithm: ${result.evidenceManifest.algorithm}. ` +
        `Evidence records: ${result.evidenceManifest.leafCount}. ` +
        `Merkle root: ${result.evidenceManifest.merkleRoot}. ` +
        `Manifest hash: ${result.evidenceManifest.manifestHash}. ` +
        "Download the manifest JSON from the audit page and recompute the " +
        "leaf hashes, root, and manifest hash offline to check that no " +
        "evidence record was changed after the audit.",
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
