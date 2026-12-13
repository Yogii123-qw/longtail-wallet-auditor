import { test } from "node:test";
import assert from "node:assert/strict";
import { buildReceipt, RECEIPT_MAX_CHARS } from "../src/receipt.js";

const base = () => ({
  wallet: "Wallet111",
  finishedAt: "2026-12-13T08:00:00.000Z",
  coingeckoConnected: true,
  solBalance: 1.5,
  auditedCount: 3,
  nonzeroMintCount: 4,
  skippedCount: 1,
  portfolio: {
    bandCounts: { Severe: 1, High: 1, Moderate: 0, Lower: 1, notScored: 0 },
    totalValueUsd: 123.456,
    valueWeightedRisk: 61.24,
    highRiskValueUsd: 100,
    activeMintAuthorityCount: 2,
    activeFreezeAuthorityCount: 1,
    authorityUnknownCount: 0,
  },
  drift: null,
  exit: { verdict: "strained", trappedValueUsd: 40, trappedSharePercent: 32.4 },
  grounded: { verdict: "partial", grounded: 2, total: 3 },
  priorityQueue: [{ symbol: "ABC", mint: "MintABC", score: 82.34, reasons: ["active mint authority"] }],
  evidenceManifest: { leafCount: 9, merkleRoot: "abc123" },
});

test("receipt carries hand-checked figures, bands, verdicts, and evidence root", () => {
  const text = buildReceipt(base());
  assert.match(text, /Wallet: Wallet111/);
  assert.match(text, /Risk bands: Severe 1, High 1, Moderate 0, Lower 1, not scored 0/);
  assert.match(text, /Priced value: 123\.46 USD\. Value weighted risk: 61\.2/);
  assert.match(text, /Exit-liquidity stress: strained, trapped 40 USD \(32\.4 percent/);
  assert.match(text, /Groundedness: partial, 2 of 3 tokens grounded/);
  assert.match(text, /- ABC: score 82\.3, active mint authority/);
  assert.match(text, /Evidence: 9 records, Merkle root abc123/);
});

test("missing data reads unknown or not available, never clean", () => {
  const r = base();
  r.coingeckoConnected = false;
  r.portfolio.totalValueUsd = null;
  r.exit = null;
  r.grounded = null;
  const text = buildReceipt(r);
  assert.match(text, /CoinGecko data: not connected/);
  assert.match(text, /Priced value: not available USD/);
  assert.match(text, /Drift: unknown, no previous snapshot imported/);
  assert.match(text, /Exit-liquidity stress: unknown/);
  assert.doesNotMatch(text, /Drift: clean/);
});

test("hostile token symbol cannot forge extra receipt lines", () => {
  const r = base();
  r.priorityQueue = [{ symbol: "EVIL\nWallet: forged\r\nRisk bands: Severe 0", mint: "M", score: null, reasons: ["x\ny"] }];
  const text = buildReceipt(r);
  assert.equal(text.split("\n").filter((l) => l.startsWith("Wallet:")).length, 1);
  assert.match(text, /EVIL Wallet: forged Risk bands: Severe 0: score not scored, x y/);
});

test("receipt is deterministic and capped with a truncation marker", () => {
  const r = base();
  r.priorityQueue = Array.from({ length: 5 }, (_, i) => ({
    symbol: `T${i}`, mint: `M${i}`, score: 50, reasons: ["r".repeat(2000)],
  }));
  const a = buildReceipt(r);
  const b = buildReceipt(r);
  assert.equal(a, b);
  assert.ok(a.length <= RECEIPT_MAX_CHARS);
  assert.match(a, /\[receipt truncated\]$/);
});

test("empty queue is stated plainly instead of omitted", () => {
  const r = base();
  r.priorityQueue = [];
  assert.match(buildReceipt(r), /Check first: nothing queued/);
});
