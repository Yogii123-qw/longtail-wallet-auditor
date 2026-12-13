// Deterministic change alerts over a real imported snapshot. Rules are
// fixed here and documented in the README. An alert fires only on a
// measured change between the snapshot and the current audit; missing
// data on either side means no alert, never a guessed one.

const SEVERITY_ORDER = { critical: 0, high: 1, watch: 2, info: 3 };

export function changeAlerts(before, token) {
  const alerts = [];
  const add = (severity, code, message) =>
    alerts.push({ mint: token.mint, symbol: token.symbol ?? null, severity, code, message });
  if (!before) return alerts;

  if (before.score !== null && before.score !== undefined && token.score !== null) {
    const delta = Math.round((token.score - before.score) * 10) / 10;
    if (delta >= 10) add("high", "score_worsened", `Risk score worsened by ${delta} points since the snapshot.`);
    if (delta <= -10) add("info", "score_improved", `Risk score improved by ${Math.abs(delta)} points since the snapshot.`);
  }
  // Authority alerts need a chain read on both sides. A snapshot without
  // chain data proves nothing about a change.
  if (before.chain && token.chain) {
    for (const [field, label] of [["mintAuthority", "Mint"], ["freezeAuthority", "Freeze"]]) {
      const was = before.chain[field] ?? null;
      const now = token.chain[field] ?? null;
      if (was === null && now !== null) {
        add("critical", `${field}_activated`, `${label} authority is active now and was revoked in the snapshot.`);
      } else if (was !== null && now === null) {
        add("info", `${field}_revoked`, `${label} authority was revoked since the snapshot.`);
      }
    }
  }
  if (before.holderCount && token.holderCount !== null && token.holderCount !== undefined) {
    const dropPercent = ((before.holderCount - token.holderCount) / before.holderCount) * 100;
    if (dropPercent >= 20) {
      add("high", "holders_dropped", `Holder count fell ${Math.round(dropPercent)} percent since the snapshot.`);
    }
  }
  if (
    before.top10Percent !== null && before.top10Percent !== undefined &&
    token.top10Percent !== null && token.top10Percent !== undefined
  ) {
    const rise = Math.round((token.top10Percent - before.top10Percent) * 100) / 100;
    if (rise >= 10) {
      add("high", "concentration_rose", `Top 10 holder share rose ${rise} percentage points since the snapshot.`);
    }
  }
  if (before.priceUsd && token.priceUsd) {
    const change = ((token.priceUsd - before.priceUsd) / before.priceUsd) * 100;
    if (change <= -50) {
      add("watch", "price_halved", `Price fell ${Math.abs(Math.round(change))} percent since the snapshot.`);
    }
  }
  return alerts;
}

export function sortAlerts(alerts) {
  return [...alerts].sort(
    (a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] || a.mint.localeCompare(b.mint),
  );
}
