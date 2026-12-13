// Authority and concentration drift between two audits of the same wallet.
//
// Pure and deterministic: no network, no clock, no randomness. Inputs are the
// token rows the auditor already produces (mint, symbol, chain authorities,
// Token-2022 extensions, concentration profile). Missing chain data on either
// side is counted as unknown and never turned into a finding, so a failed RPC
// read cannot masquerade as a governance change.
//
// This is a triage signal beside the risk score, not a change to it. The
// fixed scoring weights stay untouched; drift answers a different question:
// what changed since the last audit, and how urgently should a human look?

export const RISKY_EXTENSIONS = new Set([
  "permanentDelegate",
  "transferHook",
  "transferFeeConfig",
  "pausableConfig",
  "confidentialTransferMint",
  "defaultAccountState",
  "nonTransferable",
]);

const SEVERITY_RANK = { critical: 0, high: 1, watch: 2, info: 3 };
const SEVERITY_WEIGHT = { critical: 40, high: 20, watch: 8, info: 0 };

function authorityFinding(kind, before, now) {
  // kind is "mint" or "freeze". before/now are authority addresses or null.
  if (before === now) return null;
  if (before === null && now !== null) {
    return {
      type: `${kind}_authority_added`,
      severity: "critical",
      detail: `${kind} authority was revoked in the snapshot and is active now (${now})`,
    };
  }
  if (before !== null && now === null) {
    return {
      type: `${kind}_authority_revoked`,
      severity: "info",
      detail: `${kind} authority was active in the snapshot (${before}) and is revoked now`,
    };
  }
  return {
    type: `${kind}_authority_changed`,
    severity: "high",
    detail: `${kind} authority changed hands from ${before} to ${now}`,
  };
}

function extensionFindings(beforeExt, nowExt) {
  const before = new Set(beforeExt ?? []);
  const now = new Set(nowExt ?? []);
  const findings = [];
  for (const ext of [...now].filter((e) => !before.has(e)).sort()) {
    findings.push({
      type: "extension_added",
      severity: RISKY_EXTENSIONS.has(ext) ? "high" : "watch",
      detail: `Token-2022 extension added since snapshot: ${ext}`,
    });
  }
  for (const ext of [...before].filter((e) => !now.has(e)).sort()) {
    findings.push({
      type: "extension_removed",
      severity: "info",
      detail: `Token-2022 extension present in snapshot is gone now: ${ext}`,
    });
  }
  return findings;
}

function hhiFinding(beforeHhi, nowHhi) {
  if (typeof beforeHhi !== "number" || typeof nowHhi !== "number") return null;
  const delta = Math.round(nowHhi - beforeHhi);
  if (delta >= 500) {
    return {
      type: "concentration_surge",
      severity: "high",
      detail: `partial top-10 HHI rose ${delta} points (${Math.round(beforeHhi)} to ${Math.round(nowHhi)})`,
      hhiDelta: delta,
    };
  }
  if (delta >= 250) {
    return {
      type: "concentration_rise",
      severity: "watch",
      detail: `partial top-10 HHI rose ${delta} points (${Math.round(beforeHhi)} to ${Math.round(nowHhi)})`,
      hhiDelta: delta,
    };
  }
  if (delta <= -500) {
    return {
      type: "concentration_easing",
      severity: "info",
      detail: `partial top-10 HHI fell ${-delta} points (${Math.round(beforeHhi)} to ${Math.round(nowHhi)})`,
      hhiDelta: delta,
    };
  }
  return null;
}

export function authorityDrift(snapshotTokens = [], currentTokens = []) {
  const previous = new Map((snapshotTokens ?? []).map((t) => [t.mint, t]));
  const findings = [];
  let checkedCount = 0;
  let unknownCount = 0;

  for (const token of currentTokens ?? []) {
    const before = previous.get(token.mint);
    if (!before) continue; // new holding: the diff layer already reports it
    if (!before.chain || !token.chain) {
      unknownCount += 1;
      continue; // no chain read on one side: silent, counted, never guessed
    }
    checkedCount += 1;
    const rows = [
      authorityFinding("mint", before.chain.mintAuthority ?? null, token.chain.mintAuthority ?? null),
      authorityFinding("freeze", before.chain.freezeAuthority ?? null, token.chain.freezeAuthority ?? null),
      ...extensionFindings(before.chain.extensions, token.chain.extensions),
      hhiFinding(before.concentration?.top10Hhi, token.concentration?.top10Hhi),
    ].filter(Boolean);
    for (const row of rows) {
      findings.push({ mint: token.mint, symbol: token.symbol ?? before.symbol ?? null, ...row });
    }
  }

  findings.sort(
    (a, b) =>
      SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] ||
      a.mint.localeCompare(b.mint) ||
      a.type.localeCompare(b.type) ||
      a.detail.localeCompare(b.detail),
  );

  const counts = { critical: 0, high: 0, watch: 0, info: 0 };
  for (const f of findings) counts[f.severity] += 1;
  const driftIndex = Math.min(
    100,
    findings.reduce((sum, f) => sum + SEVERITY_WEIGHT[f.severity], 0),
  );

  return {
    checkedCount,
    unknownCount,
    counts,
    driftIndex,
    verdict:
      counts.critical > 0
        ? "critical drift: inspect before signing anything"
        : counts.high > 0
          ? "material drift: inspect the flagged tokens"
          : counts.watch > 0
            ? "minor drift: worth a look"
            : checkedCount > 0
              ? "no authority or concentration drift detected"
              : "drift unknown: no token had chain data on both sides",
    findings,
  };
}

export function driftMemoLines(report) {
  const lines = [
    "## Authority and concentration drift",
    "",
    `Checked ${report.checkedCount} token(s) with chain data on both audits; ` +
      `${report.unknownCount} unknown (missing chain read, not guessed). ` +
      `Drift index ${report.driftIndex}/100. Verdict: ${report.verdict}.`,
    "",
  ];
  if (!report.findings.length) {
    lines.push("No drift findings.", "");
    return lines;
  }
  for (const f of report.findings) {
    lines.push(`- [${f.severity}] ${f.symbol ?? f.mint}: ${f.detail}`);
  }
  lines.push("");
  return lines;
}
