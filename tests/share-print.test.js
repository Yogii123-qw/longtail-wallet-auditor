import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { handler } from "../server.js";

const html = readFileSync(new URL("../public/index.html", import.meta.url), "utf8");
const app = readFileSync(new URL("../public/app.js", import.meta.url), "utf8");
const css = readFileSync(new URL("../public/styles.css", import.meta.url), "utf8");

function pngSize(path) {
  const buf = readFileSync(new URL(path, import.meta.url));
  assert.equal(buf.subarray(1, 4).toString("ascii"), "PNG");
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

test("share card is a real 1200x630 image wired into og and twitter meta", () => {
  assert.deepEqual(pngSize("../public/og.png"), { width: 1200, height: 630 });
  assert.match(html, /property="og:image" content="https:\/\/longtail-wallet-auditor\.vercel\.app\/og\.png"/);
  assert.match(html, /property="og:image:width" content="1200"/);
  assert.match(html, /property="og:image:height" content="630"/);
  assert.match(html, /name="twitter:image" content="https:\/\/longtail-wallet-auditor\.vercel\.app\/og\.png"/);
  assert.match(html, /name="theme-color" content="#0b1220"/);
});

test("web manifest parses and points at the real 512 logo", () => {
  const manifest = JSON.parse(readFileSync(new URL("../public/site.webmanifest", import.meta.url), "utf8"));
  assert.equal(manifest.name, "LongTail Wallet Auditor");
  assert.equal(manifest.theme_color, "#0b1220");
  assert.equal(manifest.icons[0].src, "/logo.png");
  assert.deepEqual(pngSize("../public/logo.png"), { width: 512, height: 512 });
  assert.match(html, /rel="manifest" href="\/site\.webmanifest"/);
});

test("print report button opens evidence for print and restores it after", () => {
  assert.match(html, /id="printReport"[^>]*>Print report</);
  assert.match(app, /printReport.*window\.print\(\)/);
  assert.match(app, /beforeprint[\s\S]*details:not\(\[open\]\)[\s\S]*el\.open = true/);
  assert.match(app, /afterprint[\s\S]*el\.open = false/);
  assert.match(css, /@media print \{[\s\S]*\.results-actions, \.filter-row, \.no-print/);
  assert.match(css, /@media print \{[\s\S]*break-inside: avoid/);
});

test("server serves share card and manifest with correct types, health names them", async () => {
  async function call(url) {
    const res = {
      status: null, headers: {}, body: "",
      setHeader(n, v) { this.headers[n.toLowerCase()] = v; },
      writeHead(s, h) { this.status = s; for (const [n, v] of Object.entries(h ?? {})) this.headers[n.toLowerCase()] = v; },
      end(c) { if (c !== undefined) this.body += Buffer.isBuffer(c) ? c.toString("utf8") : c; },
    };
    await handler({ url, method: "GET", headers: {}, socket: { remoteAddress: "203.0.113.9" },
      async *[Symbol.asyncIterator]() {} }, res);
    return res;
  }
  const og = await call("/og.png");
  assert.equal(og.status, 200);
  assert.equal(og.headers["content-type"], "image/png");
  const man = await call("/site.webmanifest");
  assert.equal(man.status, 200);
  assert.equal(man.headers["content-type"], "application/manifest+json");
  const health = JSON.parse((await call("/api/health")).body);
  assert.ok(health.features.includes("print-report"));
  assert.ok(health.features.includes("share-card"));
});
