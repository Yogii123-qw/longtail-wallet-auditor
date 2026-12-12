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

async function loadHealth() {
  const banner = $("cgBanner");
  try {
    const res = await fetch("/api/health");
    const data = await res.json();
    if (data.coingeckoConnected) {
      banner.innerHTML =
        '<span class="ok">CoinGecko connected.</span> <strong>Live market, holder, and pool data</strong> ' +
        "will be fetched server-side for each audit. Data powered by Coingecko.";
    } else {
      banner.innerHTML =
        '<span class="warn">CoinGecko not connected.</span> No API key is configured on this server, ' +
        "so market, holder, and pool figures will be absent rather than estimated. " +
        "Solana RPC reads and authority checks still run.";
    }
  } catch {
    banner.textContent = "Server status could not be read. Audits may fail until the server responds.";
  }
}

$("themeToggle").addEventListener("click", () => {
  const root = document.documentElement;
  const next = root.dataset.theme === "dark" ? "light" : "dark";
  root.dataset.theme = next;
  $("themeToggle").textContent = next === "dark" ? "Light theme" : "Dark theme";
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

function metric(label, value) {
  return `<div class="metric"><div class="label">${esc(label)}</div><div class="value">${esc(value)}</div></div>`;
}

function renderResult(result) {
  lastResult = result;
  $("results").hidden = false;
  $("resultMeta").textContent =
    `Wallet ${result.wallet}. Audit finished ${result.finishedAt} UTC. ` +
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
  ];
  $("summary").innerHTML = cards
    .map(([label, value]) => `<div class="summary-card"><div class="value">${esc(value)}</div><div class="label">${esc(label)}</div></div>`)
    .join("");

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
    $("diffPanel").innerHTML =
      `<h3>Diff against imported snapshot</h3><ul class="diff-list">${rows.join("")}</ul>`;
  } else {
    $("diffPanel").innerHTML = "";
  }

  if (result.tokens.length === 0) {
    $("tokenList").innerHTML =
      '<div class="empty-state">No nonzero token balances were found for this wallet. ' +
      "The SOL balance and token account counts above come straight from Solana RPC.</div>";
    return;
  }

  $("tokenList").innerHTML = result.tokens.map((token) => {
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
        ${metric("GT score", fmt(token.gtScore, 1))}
        ${metric("Holders", fmt(token.holderCount, 0))}
        ${metric("Top 10 holders %", fmt(token.top10Percent, 2))}
        ${metric("Authority on chain", authority)}
      </div>
      ${flags}
      ${errors}
      <details>
        <summary>Evidence for this token</summary>
        <ul class="evidence-list">${evidence || "<li>No upstream evidence recorded.</li>"}</ul>
      </details>
    </article>`;
  }).join("");
}

$("auditForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const address = $("address").value.trim();
  const errorBox = $("formError");
  errorBox.hidden = true;
  $("progress").hidden = false;
  $("runButton").disabled = true;
  const started = Date.now();
  const timer = setInterval(() => {
    const seconds = Math.round((Date.now() - started) / 1000);
    $("progressText").textContent = `Audit running for ${seconds}s. Reading Solana RPC and CoinGecko.`;
  }, 1000);
  try {
    const res = await fetch("/api/audit", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ address, snapshot }),
    });
    const data = await res.json();
    if (!data.ok) throw new Error(data.error || "Audit failed");
    renderResult(data.result);
    $("results").scrollIntoView({ behavior: "smooth", block: "start" });
  } catch (err) {
    errorBox.textContent = `${err.message} Check the address, then run the audit again.`;
    errorBox.hidden = false;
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

$("downloadMemo").addEventListener("click", () => {
  if (lastResult) download("wallet-audit-memo.md", lastResult.memo, "text/markdown");
});

$("exportSnapshot").addEventListener("click", () => {
  if (lastResult) {
    const { memo, ...snapshotData } = lastResult;
    download("wallet-audit-snapshot.json", JSON.stringify(snapshotData, null, 2), "application/json");
  }
});

loadHealth();
