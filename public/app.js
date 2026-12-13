"use strict";

const $ = (id) => document.getElementById(id);
let snapshot = null;
let lastResult = null;

function esc(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function fmt(value, digits = 4) {
  if (value === null || value === undefined) return "not available";
  if (typeof value !== "number") return String(value);
  return Number(value.toFixed(digits)).toLocaleString("en-US", { maximumFractionDigits: digits });
}

function bandClass(band) {
  if (band === "Lower") return "band-lower";
  if (band === "Moderate") return "band-moderate";
  if (band === "High") return "band-high";
  if (band === "Severe") return "band-severe";
  return "band-none";
}

function renderDrivers(token) {
  const info = token.drivers;
  if (!info || !Array.isArray(info.drivers) || info.drivers.length === 0) return "";
  const rows = info.drivers.map((d) => {
    const share = d.sharePercent === null ? "no earned points" : `${fmt(d.sharePercent, 1)}% of earned points`;
    return `<li class="driver-row">
      <span class="driver-label">${esc(d.label)}</span>
      <span class="driver-bar" role="img" aria-label="${esc(d.label)}: ${esc(fmt(d.points, 1))} of ${esc(d.weight)} points, ${esc(share)}"><span class="driver-fill" style="width:${esc(Math.min(100, Math.max(0, d.intensityPercent)))}%"></span></span>
      <span class="driver-value">${esc(fmt(d.points, 1))} / ${esc(d.weight)} pts, ${esc(share)}</span>
    </li>`;
  }).join("");
  const missing = info.missing && info.missing.length
    ? `<p class="hint">Missing, not guessed: ${esc(info.missing.map((m) => m.label).join(", "))}.</p>` : "";
  const top = info.topDriver
    ? `<p class="driver-top">Top driver: <strong>${esc(info.topDriver.label)}</strong> (${esc(fmt(info.topDriver.sharePercent, 1))}% of earned points).</p>`
    : `<p class="driver-top">No component earned points above zero.</p>`;
  return `<div class="drivers"><h4>Why this score</h4>${top}<ul class="driver-list">${rows}</ul>${missing}</div>`;
}

async function loadHealth() {
  const banner = $("cgBanner");
  try {
    const res = await fetch("/api/health");
    const data = await res.json();
    if (data.coingeckoConnected) {
      banner.innerHTML =
        '<span class="ok">CoinGecko connected.</span> <strong>Live market, holder, and pool data</strong> ' +
        "will be fetched server-side for each audit. Data powered by CoinGecko.";
    } else {
      banner.innerHTML =
        '<span class="warn">CoinGecko not connected.</span> No API key is configured on this server, ' +
        "so market, holder, and pool figures will be absent rather than estimated. " +
        "Solana RPC reads and authority checks still run.";
    }
    // Name the build actually serving this page, so a stale deployment
    // is visible on the page itself instead of only in /api/health.
    const stamp = window.BuildStamp.describeBuildStamp(data);
    banner.innerHTML +=
      ' <span class="' + (stamp.current ? "ok" : "warn") + '">' + esc(stamp.label) + "</span>";
  } catch {
    banner.textContent = "Server status could not be read. Audits may fail until the server responds.";
  }
}

$("themeToggle").addEventListener("click", () => {
  const root = document.documentElement;
  const next = root.dataset.theme === "dark" ? "light" : "dark";
  root.dataset.theme = next;
  $("themeToggle").textContent = next === "dark" ? "Light theme" : "Dark theme";
  $("themeToggle").setAttribute("aria-pressed", String(next === "light"));
});

$("snapshotFile").addEventListener("change", async (event) => {
  const file = event.target.files[0];
  if (!file) return;
  try {
    snapshot = JSON.parse(await file.text());
    $("snapshotStatus").textContent =
      `Snapshot imported for wallet ${snapshot.wallet ?? "unknown"}, finished ${snapshot.finishedAt ?? "unknown"}. ` +
      "The next audit will show a diff.";
  } catch {
    snapshot = null;
    $("snapshotStatus").textContent = "That file is not a valid snapshot JSON. Nothing was imported.";
  }
});

$("manifestFile").addEventListener("change", async (event) => {
  const file = event.target.files[0];
  const verdictBox = $("manifestVerdict");
  if (!file) return;
  verdictBox.textContent = "Verifying manifest locally in this page.";
  try {
    const manifest = JSON.parse(await file.text());
    const verdict = await window.ManifestVerify.verifyManifest(manifest);
    if (verdict.ok) {
      verdictBox.textContent =
        `Manifest intact. Wallet ${manifest.wallet ?? "unknown"}, ` +
        `${manifest.leafCount} evidence leaves, finished ${manifest.finishedAt ?? "unknown"} UTC, ` +
        `Merkle root ${String(manifest.merkleRoot).slice(0, 16)}... ` +
        "Every leaf, the root, and the manifest hash recomputed in this page match.";
    } else {
      verdictBox.textContent =
        `Manifest does not verify: ${verdict.errors.join("; ")}. ` +
        "Do not trust this evidence set as the audit output.";
    }
  } catch (err) {
    verdictBox.textContent =
      err instanceof SyntaxError
        ? "That file is not valid JSON. Nothing was verified."
        : `Verification could not run: ${err.message}`;
  } finally {
    event.target.value = "";
  }
});

function metric(label, value) {
  return `<div class="metric"><div class="label">${esc(label)}</div><div class="value">${esc(value)}</div></div>`;
}

function renderResult(result) {
  lastResult = result;
  $("results").hidden = false;
  $("resultMeta").textContent =
    `Wallet ${result.wallet}. Audit finished ${result.finishedAt} UTC, ` +
    `${window.ResultFreshness.describeResultAge(result.finishedAt, Date.now()).label}. ` +
    (result.coingeckoConnected
      ? "CoinGecko data connected."
      : "CoinGecko not connected, market figures absent.") +
    ` Ordering basis for the 25 token cap: ${result.orderingBasis === "usd_value" ? "USD value" : "token amount"}.`;

  const cards = [
    ["SOL balance", fmt(result.solBalance, 6)],
    ["Token accounts", fmt(result.tokenAccountCount, 0)],
    ["Nonzero mints", fmt(result.nonzeroMintCount, 0)],
    ["Audited in full", fmt(result.auditedCount, 0)],
    ["Skipped by cap", fmt(result.skippedCount, 0)],
    ["Scored tokens", fmt(result.scoredCount, 0)],
    ["Priced value USD", fmt(result.portfolio?.totalValueUsd, 2)],
    ["Value weighted risk", fmt(result.portfolio?.valueWeightedRisk, 1)],
    ["Value scoring 50+", fmt(result.portfolio?.highRiskValueUsd, 2)],
    ["Active mint authority", fmt(result.portfolio?.activeMintAuthorityCount, 0)],
    ["Holder cliff aggregate", result.portfolio?.holderCliff?.aggregateMultiple == null ? "not available" : `${fmt(result.portfolio.holderCliff.aggregateMultiple, 2)}x summed reserve, ${fmt(result.portfolio.holderCliff.flaggedCount, 0)} flagged, ${fmt(result.portfolio.holderCliff.unknownCount, 0)} unknown`],
  ];
  $("summary").innerHTML = cards
    .map(([label, value]) => `<div class="summary-card"><div class="value">${esc(value)}</div><div class="label">${esc(label)}</div></div>`)
    .join("");

  const queue = result.priorityQueue ?? [];
  $("queuePanel").innerHTML = queue.length
    ? `<h3>Check first queue</h3><p class="hint">Ordered by measured urgency. Inspection order only, not trade advice.</p><ul class="flags">${queue.map((q) => `<li><strong>${esc(q.symbol ?? q.mint)}</strong> score ${esc(q.score === null ? "not scored" : fmt(q.score, 1))}: ${esc(q.reasons.join("; "))}</li>`).join("")}</ul>`
    : "";

  const renderFindings = (title, report, summary) => {
    if (!report) return "";
    const rows = (report.findings ?? []).slice(0, 12).map((f) =>
      `<li><strong>${esc(f.severity)}</strong> ${esc(f.symbol ?? f.mint)}: ${esc(f.detail ?? f.message ?? f.code ?? "")}</li>`);
    return `<h3>${esc(title)}</h3><p class="hint">${esc(summary)}</p>` +
      (rows.length ? `<ul class="flags">${rows.join("")}</ul>` : '<p class="hint">No findings.</p>');
  };
  $("driftPanel").innerHTML = result.drift
    ? renderFindings("Authority and concentration drift", result.drift,
        `Verdict: ${result.drift.verdict}. Drift index ${fmt(result.drift.driftIndex, 0)} of 100. Checked ${fmt(result.drift.checkedCount, 0)}, unknown ${fmt(result.drift.unknownCount, 0)}.`)
    : '<h3>Authority and concentration drift</h3><p class="hint">Import a previous snapshot to run the drift check. Without one, drift is unknown, not clean.</p>';
  $("exitPanel").innerHTML = renderFindings("Exit-liquidity stress", result.exit,
    `Verdict: ${result.exit?.verdict ?? "unknown"}. Trapped value ${fmt(result.exit?.trappedValueUsd, 2)} USD (${fmt(result.exit?.trappedSharePercent, 1)} percent of priced value). Unknown ${fmt(result.exit?.unknownCount, 0)} tokens.`);
  $("groundedPanel").innerHTML = renderFindings("Groundedness check", result.grounded,
    `Verdict: ${result.grounded?.verdict ?? "unknown"}. Grounded ${fmt(result.grounded?.grounded, 0)} of ${fmt(result.grounded?.total, 0)} tokens, ${fmt((result.grounded?.groundedValueShare ?? 0) * 100, 1)} percent of priced value.`);
  $("steps").innerHTML = result.steps.map((s) => `<li>${esc(s.step)} (${esc(s.at)} UTC)</li>`).join("");

  if (result.diff) {
    const rows = result.diff.changes.map((change) => {
      const parts = [change.mint, change.change.replaceAll("_", " ")];
      if (change.scoreDelta !== undefined) parts.push(`score delta ${change.scoreDelta}`);
      if (change.holderCountDelta !== undefined) parts.push(`holders delta ${change.holderCountDelta}`);
      if (change.mintAuthorityChanged) parts.push("mint authority changed");
      if (change.freezeAuthorityChanged) parts.push("freeze authority changed");
      if (change.priceChangePercent !== undefined) parts.push(`price change ${change.priceChangePercent}%`);
      return `<li>${esc(parts.join(", "))}</li>`;
    });
    const alertRows = (result.diff.alerts ?? []).map(
      (a) => `<li><strong>${esc(a.severity)}</strong> ${esc(a.symbol ?? a.mint)}: ${esc(a.message)}</li>`,
    );
    $("diffPanel").innerHTML =
      (alertRows.length ? `<h3>Change alerts</h3><ul class="flags">${alertRows.join("")}</ul>` : "") +
      `<h3>Diff against imported snapshot</h3><ul class="diff-list">${rows.join("")}</ul>`;
  } else {
    $("diffPanel").innerHTML = "";
  }

  renderTokens();
}

function renderTokens() {
  const result = lastResult;
  if (!result) return;
  const sortKey = $("tokenSort").value;
  const visible = window.TokenFilter.sortTokens(
    window.TokenFilter.filterTokens(result.tokens, {
      band: $("bandFilter").value,
      query: $("tokenSearch").value,
    }),
    sortKey,
  );
  $("tokenListHeading").textContent = {
    risk: "Tokens ranked by risk",
    value: "Tokens by highest value",
    score: "Tokens by highest score",
    coverage: "Tokens by lowest data coverage",
  }[sortKey] ?? "Tokens ranked by risk";
  $("filterCount").textContent =
    `Showing ${visible.length} of ${result.tokens.length} audited tokens.`;
  if (result.tokens.length === 0) {
    $("tokenList").innerHTML =
      '<div class="empty-state">No nonzero token balances were found for this wallet. ' +
      "The SOL balance and token account counts above come straight from Solana RPC.</div>";
    return;
  }
  if (visible.length === 0) {
    $("tokenList").innerHTML =
      '<div class="empty-state">No audited tokens match this filter. ' +
      "Clear the search or choose All bands to see the full ranked list.</div>";
    return;
  }

  $("tokenList").innerHTML = visible.map((token) => {
    const title = token.symbol
      ? `${token.symbol}${token.name ? `, ${token.name}` : ""}`
      : "Unknown symbol";
    const scoreText = token.score === null ? "Not scored" : fmt(token.score, 1);
    const authority = token.chain
      ? `mint ${token.chain.mintAuthority ? "active" : "revoked"}, freeze ${token.chain.freezeAuthority ? "active" : "revoked"}`
      : "not available";
    const flags = token.flags.length
      ? `<ul class="flags">${token.flags.map((f) => `<li>${esc(f)}</li>`).join("")}</ul>`
      : "";
    const errors = token.errors.length
      ? `<ul class="errors">${token.errors.map((e) => `<li>${esc(e)}</li>`).join("")}</ul>`
      : "";
    const evidence = token.evidence
      .map(
        (ev) =>
          `<li>${esc(ev.source)} <code>${esc(ev.endpoint)}</code>, fetched ${esc(ev.fetchedAt)} UTC, ` +
          `HTTP ${esc(ev.status)}${ev.cached ? ", from cache" : ""}, sha256 <code>${esc(ev.sha256)}</code></li>`,
      )
      .join("");
    return `
    <article class="token-card">
      <div class="token-head">
        <div>
          <div class="token-name">${esc(title)}</div>
          <div class="token-mint">${esc(token.mint)}</div>
        </div>
        <div class="score-box">
          <div class="score-value ${bandClass(token.band)}">${esc(scoreText)}</div>
          <div class="score-band ${bandClass(token.band)}">${esc(token.band)} risk</div>
          <div class="hint">Data coverage ${esc(token.coveragePercent)}%</div>
        </div>
      </div>
      <div class="metric-grid">
        ${metric("Balance", fmt(token.uiAmount, 6))}
        ${metric("Value USD", fmt(token.valueUsd, 2))}
        ${metric("Price USD", fmt(token.priceUsd, 8))}
        ${metric("24h change %", fmt(token.change24hPercent, 2))}
        ${metric("24h volume USD", fmt(token.volume24hUsd, 0))}
        ${metric("Market cap USD", fmt(token.marketCapUsd, 0))}
        ${metric("Pool reserve USD", fmt(token.reserveUsd, 0))}
        ${metric("GT score", fmt(token.gtScore, 1))}
        ${metric("Holders", fmt(token.holderCount, 0))}
        ${metric("Top 10 holders %", fmt(token.top10Percent, 2))}
        ${metric("Largest holder %", fmt(token.concentration?.largestPercent, 2))}
        ${metric("Top 3 holders %", fmt(token.concentration?.top3Percent, 2))}
        ${metric("Top-10 HHI (partial)", token.concentration ? `${token.concentration.top10Hhi} ${token.concentration.label}` : "not available")}
        ${metric("Top-10 value vs pool reserve", token.holderCliff ? `${fmt(token.holderCliff.top10ValueUsd, 0)} USD, ${fmt(token.holderCliff.reserveMultiple, 2)}x reserve (${esc(token.holderCliff.band)})` : "not available")}
        ${metric("Authority on chain", authority)}
      </div>
      ${renderDrivers(token)}
      ${flags}
      ${errors}
      <details>
        <summary>Evidence for this token</summary>
        <ul class="evidence-list">${evidence || "<li>No upstream evidence recorded.</li>"}</ul>
      </details>
    </article>`;
  }).join("");
}

$("bandFilter").addEventListener("change", renderTokens);
$("tokenSort").addEventListener("change", renderTokens);
$("tokenSearch").addEventListener("input", renderTokens);

$("auditForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const address = $("address").value.trim();
  const errorBox = $("formError");
  errorBox.hidden = true;
  $("address").setAttribute("aria-invalid", "false");
  $("progress").hidden = false;
  $("runButton").disabled = true;
  const started = Date.now();
  const timer = setInterval(() => {
    const seconds = Math.round((Date.now() - started) / 1000);
    $("progressElapsed").textContent = `${seconds}s elapsed.`;
  }, 1000);
  try {
    let res;
    try {
      res = await fetch("/api/audit", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ address, snapshot }),
        // The server allows a 120 second request. Give up just before
        // that so the judge gets a named timeout, not a hung spinner.
        signal: AbortSignal.timeout(110000),
      });
    } catch (err) {
      throw Object.assign(new Error("audit request failed"), {
        auditFailure: window.AuditErrors.classifyAuditFailure({
          name: err.name,
          networkError: err.name === "TypeError",
        }),
      });
    }
    const text = await res.text();
    let data = null;
    try { data = JSON.parse(text); } catch { data = null; }
    if (!data || !data.ok) {
      throw Object.assign(new Error("audit failed"), {
        auditFailure: window.AuditErrors.classifyAuditFailure({
          status: res.status,
          code: data?.code,
          serverError: data?.error,
          nonJsonResponse: data === null,
        }),
      });
    }
    renderResult(data.result);
    window.history.replaceState(null, "", auditLink(address));
    $("resultsHeading").focus({ preventScroll: true });
    $("results").scrollIntoView({ behavior: "smooth", block: "start" });
  } catch (err) {
    const failure = err.auditFailure ?? window.AuditErrors.classifyAuditFailure({});
    errorBox.textContent = lastResult
      ? `${failure.message} ${window.ResultFreshness.describePreviousResult(lastResult, address, Date.now())}`
      : failure.message;
    errorBox.hidden = false;
    $("address").setAttribute("aria-invalid", String(failure.addressInvalid));
  } finally {
    clearInterval(timer);
    $("progress").hidden = true;
    $("runButton").disabled = false;
  }
});

function download(filename, text, type) {
  const blob = new Blob([text], { type });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = filename;
  link.click();
  URL.revokeObjectURL(link.href);
}

$("printReport").addEventListener("click", () => window.print());
// Print and Save as PDF must show evidence, not collapsed details.
// Open every details element for the print render, then restore the
// exact open state the reader had on screen.
let printClosedDetails = [];
window.addEventListener("beforeprint", () => {
  printClosedDetails = [...document.querySelectorAll("details:not([open])")];
  for (const el of printClosedDetails) el.open = true;
});
window.addEventListener("afterprint", () => {
  for (const el of printClosedDetails) el.open = false;
  printClosedDetails = [];
});

$("downloadMemo").addEventListener("click", () => {
  if (lastResult) download("wallet-audit-memo.md", lastResult.memo, "text/markdown");
});

$("downloadCsv").addEventListener("click", () => {
  if (lastResult?.csv) download("wallet-audit-tokens.csv", lastResult.csv, "text/csv");
});

$("exportSnapshot").addEventListener("click", () => {
  if (lastResult) {
    const { memo, csv, receipt, ...snapshotData } = lastResult;
    download("wallet-audit-snapshot.json", JSON.stringify(snapshotData, null, 2), "application/json");
  }
});

$("downloadManifest").addEventListener("click", () => {
  if (lastResult?.evidenceManifest) {
    download(
      "wallet-audit-evidence-manifest.json",
      JSON.stringify(lastResult.evidenceManifest, null, 2),
      "application/json",
    );
  }
});

function auditLink(wallet) {
  const url = new URL(window.location.href);
  url.search = "";
  url.hash = "";
  url.searchParams.set("wallet", wallet);
  return url.toString();
}

$("copyReceipt").addEventListener("click", async () => {
  if (!lastResult?.receipt) return;
  const text = `${lastResult.receipt}\nAudit link: ${auditLink(lastResult.wallet)}`;
  try {
    await navigator.clipboard.writeText(text);
    $("copyReceipt").textContent = "Receipt copied";
  } catch {
    window.prompt("Copy this audit receipt", text);
  }
  setTimeout(() => { $("copyReceipt").textContent = "Copy audit receipt"; }, 2500);
});

$("copyAuditLink").addEventListener("click", async () => {
  if (!lastResult) return;
  const link = auditLink(lastResult.wallet);
  try {
    await navigator.clipboard.writeText(link);
    $("copyAuditLink").textContent = "Audit link copied";
  } catch {
    window.prompt("Copy this audit link", link);
  }
  setTimeout(() => { $("copyAuditLink").textContent = "Copy audit link"; }, 2500);
});

const walletParam = new URLSearchParams(window.location.search).get("wallet");
if (walletParam) {
  $("address").value = walletParam.trim();
  $("snapshotStatus").textContent = "Wallet loaded from the audit link. Press Audit wallet to run it.";
}

loadHealth();
