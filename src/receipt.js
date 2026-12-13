// Short copyable audit receipt: the paste-ready summary a judge or wallet
// owner can drop into notes. Distinct from the full memo download. Every
// figure comes from the audit result; missing data reads as not available
// or unknown, never as clean. Source metadata is flattened to one line so
// a hostile token symbol cannot forge extra receipt lines.

const clean = (value) =>
  String(value ?? "").replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim();

const fmt = (value, digits = 2) => {
  if (value === null || value === undefined || typeof value !== "number" || !Number.isFinite(value)) {
    return "not available";
  }
  return Number(value.toFixed(digits)).toString();
};

export const RECEIPT_MAX_CHARS = 4000;

export function buildReceipt(result) {
  const pf = result.portfolio ?? {};
  const bands = pf.bandCounts ?? {};
  const lines = [
    "LongTail Wallet Auditor receipt (read-only, no signing)",
    `Wallet: ${clean(result.wallet)}`,
    `Audit finished (UTC): ${clean(result.finishedAt)}`,
    result.coingeckoConnected
      ? "CoinGecko data: connected. Data powered by CoinGecko."
      : "CoinGecko data: not connected on this server. Market figures absent, not estimated.",
    `SOL balance: ${fmt(result.solBalance, 6)} SOL. Audited mints: ${fmt(result.auditedCount, 0)} of ${fmt(result.nonzeroMintCount, 0)} nonzero, skipped by cap: ${fmt(result.skippedCount, 0)}.`,
    `Risk bands: Severe ${fmt(bands.Severe, 0)}, High ${fmt(bands.High, 0)}, Moderate ${fmt(bands.Moderate, 0)}, Lower ${fmt(bands.Lower, 0)}, not scored ${fmt(bands.notScored, 0)}.`,
    `Priced value: ${fmt(pf.totalValueUsd)} USD. Value weighted risk: ${fmt(pf.valueWeightedRisk, 1)}. Value scoring 50+: ${fmt(pf.highRiskValueUsd)} USD.`,
    `Active mint authority: ${fmt(pf.activeMintAuthorityCount, 0)} mints. Active freeze authority: ${fmt(pf.activeFreezeAuthorityCount, 0)}. Authority unknown: ${fmt(pf.authorityUnknownCount, 0)}.`,
    `Drift: ${result.drift ? `${clean(result.drift.verdict)}, index ${fmt(result.drift.driftIndex, 0)} of 100` : "unknown, no previous snapshot imported"}.`,
    `Exit-liquidity stress: ${result.exit ? `${clean(result.exit.verdict)}, trapped ${fmt(result.exit.trappedValueUsd)} USD (${fmt(result.exit.trappedSharePercent, 1)} percent of priced value)` : "unknown"}.`,
    `Groundedness: ${result.grounded ? `${clean(result.grounded.verdict)}, ${fmt(result.grounded.grounded, 0)} of ${fmt(result.grounded.total, 0)} tokens grounded` : "unknown"}.`,
  ];
  const queue = (result.priorityQueue ?? []).slice(0, 5);
  if (queue.length) {
    lines.push("Check first (inspection order only, not trade advice):");
    for (const q of queue) {
      lines.push(
        `- ${clean(q.symbol ?? q.mint)}: score ${q.score === null || q.score === undefined ? "not scored" : fmt(q.score, 1)}, ${clean((q.reasons ?? []).join("; "))}`,
      );
    }
  } else {
    lines.push("Check first: nothing queued by the measured urgency rules.");
  }
  if (result.evidenceManifest) {
    lines.push(
      `Evidence: ${fmt(result.evidenceManifest.leafCount, 0)} records, Merkle root ${clean(result.evidenceManifest.merkleRoot)}. Verify the downloaded manifest in the page or offline, no API key needed.`,
    );
  }
  lines.push(
    "Limits: transparent heuristic, not a safety guarantee and not financial advice. Token names are source metadata, not proof of authenticity.",
  );
  const text = lines.join("\n");
  return text.length > RECEIPT_MAX_CHARS
    ? `${text.slice(0, RECEIPT_MAX_CHARS - 24)}\n[receipt truncated]`
    : text;
}
