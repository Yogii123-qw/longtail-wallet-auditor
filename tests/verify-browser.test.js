import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildEvidenceManifest, verifyEvidenceManifest } from "../src/manifest.js";
import { sha256Hex } from "../src/evidence.js";

// Load the exact browser file the page ships. It attaches
// ManifestVerify to globalThis outside a browser.
await import("../public/verify.js");
const { verifyManifest } = globalThis.ManifestVerify;

// Fixtures only, never presented as live data.
const ev = (endpoint, body) => ({
  source: "fixture",
  endpoint,
  fetchedAt: "2026-12-13T00:00:00.000Z",
  status: 200,
  cached: false,
  sha256: sha256Hex(body),
});
const sample = () => [
  ev("getBalance", "balance-body"),
  ev("/onchain/networks/solana/tokens/MintA/info", "info-body"),
  ev("/onchain/networks/solana/tokens/MintA/top_holders", "holders-body"),
  ev("/onchain/networks/solana/tokens/MintB/info", "info-b"),
];
const manifest = () =>
  buildEvidenceManifest({
    wallet: "WalletFixture",
    finishedAt: "2026-12-13T00:01:00.000Z",
    evidence: sample(),
  });

test("browser verifier agrees with server verifier on a clean manifest", async () => {
  const m = manifest();
  assert.deepEqual(await verifyManifest(m, sha256Hex), { ok: true, errors: [] });
  assert.deepEqual(verifyEvidenceManifest(m), { ok: true, errors: [] });
});

test("browser verifier rejects a tampered leaf field", async () => {
  const m = JSON.parse(JSON.stringify(manifest()));
  m.leaves[1].status = 500;
  const verdict = await verifyManifest(m, sha256Hex);
  assert.equal(verdict.ok, false);
  assert.ok(verdict.errors.some((e) => e.includes("leaf 1")));
  assert.equal(verifyEvidenceManifest(m).ok, false);
});

test("browser verifier rejects a removed leaf and a forged root", async () => {
  const removed = JSON.parse(JSON.stringify(manifest()));
  removed.leaves.pop();
  removed.leafCount = removed.leaves.length;
  assert.equal((await verifyManifest(removed, sha256Hex)).ok, false);
  const forged = JSON.parse(JSON.stringify(manifest()));
  forged.merkleRoot = sha256Hex("forged");
  const verdict = await verifyManifest(forged, sha256Hex);
  assert.equal(verdict.ok, false);
  assert.ok(verdict.errors.includes("merkleRoot mismatch"));
});

test("browser verifier handles empty evidence and bad envelopes", async () => {
  const empty = buildEvidenceManifest({ wallet: "W", finishedAt: "T", evidence: [] });
  assert.deepEqual(await verifyManifest(empty, sha256Hex), { ok: true, errors: [] });
  assert.equal((await verifyManifest(null, sha256Hex)).ok, false);
  assert.equal((await verifyManifest({ version: 2 }, sha256Hex)).ok, false);
  const wrongAlgo = { ...manifest(), algorithm: "md5" };
  const verdict = await verifyManifest(wrongAlgo, sha256Hex);
  assert.equal(verdict.ok, false);
  assert.ok(verdict.errors.includes("unsupported algorithm"));
  const wrongCount = { ...manifest(), leafCount: 99 };
  assert.ok(
    (await verifyManifest(wrongCount, sha256Hex)).errors.includes(
      "leafCount does not match leaves length",
    ),
  );
});

test("verify panel is wired in the page before app.js", () => {
  const html = readFileSync(new URL("../public/index.html", import.meta.url), "utf8");
  const app = readFileSync(new URL("../public/app.js", import.meta.url), "utf8");
  assert.ok(html.includes('id="manifestFile"'));
  assert.ok(html.includes('id="manifestVerdict"'));
  assert.ok(html.indexOf("/verify.js") < html.indexOf("/app.js"));
  assert.ok(app.includes("ManifestVerify.verifyManifest"));
});
