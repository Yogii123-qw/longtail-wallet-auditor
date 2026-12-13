import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync(new URL("../public/index.html", import.meta.url), "utf8");
const app = readFileSync(new URL("../public/app.js", import.meta.url), "utf8");

test("audit link deep link prefills the wallet without auto-running", () => {
  assert.ok(app.includes('new URLSearchParams(window.location.search).get("wallet")'));
  assert.match(app, /\$\("address"\)\.value = walletParam\.trim\(\)/);
  assert.doesNotMatch(app, /walletParam[\s\S]{0,200}requestSubmit/);
});

test("copy audit link button and shareable URL update exist", () => {
  assert.match(html, /id="copyAuditLink"/);
  assert.match(app, /searchParams\.set\("wallet", wallet\)/);
  assert.match(app, /history\.replaceState/);
});

test("results are announced and focusable for keyboard and screen reader users", () => {
  assert.match(html, /id="results"[^>]*aria-live="polite"/);
  assert.match(html, /id="resultsHeading" tabindex="-1"/);
  assert.match(app, /resultsHeading.*\.focus/);
});

test("csv download button exports the ranked token file", () => {
  assert.match(html, /id="downloadCsv"/);
  assert.match(app, /wallet-audit-tokens\.csv/);
  assert.match(app, /lastResult\.csv/);
});

test("risk band filter and token search controls are wired", () => {
  assert.match(html, /id="bandFilter"/);
  assert.match(html, /id="tokenSearch"/);
  assert.match(html, /id="filterCount"[^>]*role="status"/);
  assert.match(html, /src="\/filter\.js"[\s\S]*src="\/app\.js"/);
  assert.match(app, /TokenFilter\.filterTokens/);
  assert.match(app, /No audited tokens match this filter/);
});

test("token sort control is wired and relabels the list heading", () => {
  assert.match(html, /id="tokenSort"/);
  assert.match(html, /value="coverage">Lowest data coverage/);
  assert.match(html, /id="tokenListHeading"/);
  assert.match(app, /TokenFilter\.sortTokens/);
  assert.match(app, /tokenSort.*addEventListener\("change", renderTokens\)/);
});

test("why-this-score driver breakdown is rendered with text, not color alone", () => {
  assert.match(app, /Why this score/);
  assert.match(app, /renderDrivers\(token\)/);
  assert.match(app, /Top driver:/);
  assert.match(app, /driver-bar" role="img" aria-label=/);
  assert.match(app, /Missing, not guessed:/);
});

test("copy audit receipt button copies the server receipt plus audit link", () => {
  assert.match(html, /id="copyReceipt"/);
  assert.match(app, /lastResult\.receipt/);
  assert.match(app, /Audit link: \$\{auditLink\(lastResult\.wallet\)\}/);
  assert.match(app, /const \{ memo, csv, receipt, \.\.\.snapshotData \} = lastResult/);
});
