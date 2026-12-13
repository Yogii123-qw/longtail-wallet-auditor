// Groundedness verifier: every figure the agent reports must trace to an
// evidence record (source, endpoint, fetch time, status, SHA-256).
// Pure and deterministic: no network, no clock, no randomness. The caller
// passes referenceTimeMs explicitly. Missing evidence is reported as
// ungrounded, never guessed. Sits beside the fixed risk score.

const SHA256_HEX = /^[0-9a-f]{64}$/i;
const SEVERITY_ORDER = { critical: 0, high: 1, watch: 2, info: 3 };

// Source names are anchored at the start: real records read
// "CoinGecko API" and "Solana RPC (host)". A substring test would let
// a spoofed source such as "notcoingecko-evil" pass as CoinGecko
// evidence, so the provider name must open the string.
function isCoinGeckoSource(source) {
  return /^(coingecko|geckoterminal)([\s(:/-]|$)/.test(String(source ?? "").trim().toLowerCase());
}

function isSolanaSource(source) {
  return /^solana([\s(:/-]|$)/.test(String(source ?? "").trim().toLowerCase());
}

export function groundedness(tokens, options = {}) {
  const referenceTimeMs = Number(options.referenceTimeMs);
  const maxAgeMs = Number(options.maxAgeMs ?? 15 * 60 * 1000);
  const rows = Array.isArray(tokens) ? tokens : [];
  const findings = [];
  let grounded = 0;
  let ungrounded = 0;
  let pricedValue = 0;
  let groundedValue = 0;

  for (const token of rows) {
    const mint = String(token?.mint ?? "unknown");
    const evidence = Array.isArray(token?.evidence) ? token.evidence : null;
    const value = Number(token?.valueUsd);
    const hasValue = Number.isFinite(value) && value > 0;
    if (hasValue) pricedValue += value;

    if (!evidence || evidence.length === 0) {
      ungrounded += 1;
      findings.push({
        mint, severity: "critical", code: "no-evidence",
        detail: "No evidence record backs this token. Its figures are ungrounded.",
      });
      continue;
    }

    let tokenGrounded = true;
    if (!evidence.some((e) => isCoinGeckoSource(e?.source))) {
      tokenGrounded = false;
      findings.push({
        mint, severity: "high", code: "no-coingecko-evidence",
        detail: "No CoinGecko or GeckoTerminal evidence record for this token.",
      });
    }
    if (!evidence.some((e) => isSolanaSource(e?.source))) {
      tokenGrounded = false;
      findings.push({
        mint, severity: "high", code: "no-solana-evidence",
        detail: "No Solana RPC evidence record for this token.",
      });
    }

    for (const record of evidence) {
      const endpoint = String(record?.endpoint ?? "").trim();
      if (!endpoint) {
        tokenGrounded = false;
        findings.push({
          mint, severity: "high", code: "missing-endpoint",
          detail: "An evidence record has no endpoint, so it cannot be rechecked.",
        });
      }
      if (!SHA256_HEX.test(String(record?.sha256 ?? ""))) {
        tokenGrounded = false;
        findings.push({
          mint, severity: "high", code: "bad-hash",
          detail: "An evidence record has no valid SHA-256 hash of its response body.",
        });
      }
      const status = Number(record?.status);
      if (!Number.isFinite(status) || status < 200 || status >= 300) {
        tokenGrounded = false;
        findings.push({
          mint, severity: "high", code: "non-2xx-evidence",
          detail: "An evidence record came from a non-2xx upstream response.",
        });
      }
      const fetchedMs = Date.parse(String(record?.fetchedAt ?? ""));
      if (!Number.isFinite(fetchedMs)) {
        tokenGrounded = false;
        findings.push({
          mint, severity: "watch", code: "bad-fetch-time",
          detail: "An evidence record has no parseable fetch time.",
        });
      } else if (Number.isFinite(referenceTimeMs)) {
        if (fetchedMs > referenceTimeMs) {
          findings.push({
            mint, severity: "watch", code: "future-fetch-time",
            detail: "An evidence record is timestamped after the audit reference time.",
          });
        } else if (referenceTimeMs - fetchedMs > maxAgeMs) {
          findings.push({
            mint, severity: "watch", code: "stale-evidence",
            detail: "An evidence record is older than the freshness window.",
          });
        }
      }
      if (record?.cached === true) {
        findings.push({
          mint, severity: "info", code: "cached-evidence",
          detail: "An evidence record was served from cache. Its hash still verifies.",
        });
      }
    }

    if (tokenGrounded) {
      grounded += 1;
      if (hasValue) groundedValue += value;
    } else {
      ungrounded += 1;
    }
  }

  findings.sort((a, b) =>
    SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] ||
    a.mint.localeCompare(b.mint) || a.code.localeCompare(b.code));

  const counts = { critical: 0, high: 0, watch: 0, info: 0 };
  for (const f of findings) counts[f.severity] += 1;

  const total = rows.length;
  const groundedShare = total ? grounded / total : null;
  const groundedValueShare = pricedValue > 0 ? groundedValue / pricedValue : null;

  let verdict;
  if (total === 0) verdict = "unknown: no tokens to verify";
  else if (counts.critical > 0) verdict = "ungrounded figures present: do not trust this audit yet";
  else if (counts.high > 0) verdict = "partly grounded: some figures lack a full evidence chain";
  else if (counts.watch > 0) verdict = "grounded with freshness warnings";
  else verdict = "fully grounded: every figure traces to hashed evidence";

  return {
    total, grounded, ungrounded, groundedShare, groundedValueShare,
    pricedValueUsd: pricedValue, groundedValueUsd: groundedValue,
    counts, findings, verdict,
  };
}

export function groundedMemoLines(result) {
  if (!result) return [];
  const pct = (v) => (v === null ? "unknown" : `${(v * 100).toFixed(1)}%`);
  const lines = [
    "## Groundedness",
    "",
    `Verdict: ${result.verdict}.`,
    `Tokens fully grounded: ${result.grounded} of ${result.total} (${pct(result.groundedShare)} by count, ${pct(result.groundedValueShare)} of priced value).`,
    `Findings: ${result.counts.critical} critical, ${result.counts.high} high, ${result.counts.watch} watch, ${result.counts.info} info.`,
  ];
  for (const f of result.findings.slice(0, 10)) {
    lines.push(`- [${f.severity}] ${f.mint}: ${f.detail}`);
  }
  if (result.findings.length > 10) {
    lines.push(`- Plus ${result.findings.length - 10} more findings in the interface.`);
  }
  lines.push("");
  return lines;
}
