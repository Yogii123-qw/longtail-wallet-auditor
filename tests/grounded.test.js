import { test } from "node:test";
import assert from "node:assert/strict";
import { groundedness, groundedMemoLines } from "../src/grounded.js";

const REF = Date.parse("2026-12-13T06:00:00Z");
const HASH = "a".repeat(64);
const cg = { source: "coingecko", endpoint: "/onchain/networks/solana/tokens/x", fetchedAt: "2026-12-13T05:59:00Z", status: 200, sha256: HASH, cached: false };
const rpc = { source: "solana-rpc", endpoint: "getAccountInfo", fetchedAt: "2026-12-13T05:59:30Z", status: 200, sha256: "b".repeat(64), cached: false };
const good = { mint: "MintA", valueUsd: 100, evidence: [cg, rpc] };

test("fully grounded token passes with value share 1", () => {
  const r = groundedness([good], { referenceTimeMs: REF });
  assert.equal(r.grounded, 1);
  assert.equal(r.groundedValueShare, 1);
  assert.match(r.verdict, /fully grounded/);
});

test("no evidence is critical and ungrounded", () => {
  const r = groundedness([{ mint: "MintB", valueUsd: 50, evidence: [] }], { referenceTimeMs: REF });
  assert.equal(r.counts.critical, 1);
  assert.equal(r.ungrounded, 1);
  assert.match(r.verdict, /ungrounded figures/);
});

test("missing CoinGecko evidence is high", () => {
  const r = groundedness([{ mint: "MintC", evidence: [rpc] }], { referenceTimeMs: REF });
  assert.equal(r.findings[0].code, "no-coingecko-evidence");
  assert.equal(r.grounded, 0);
});

test("missing Solana evidence is high", () => {
  const r = groundedness([{ mint: "MintD", evidence: [cg] }], { referenceTimeMs: REF });
  assert.equal(r.findings[0].code, "no-solana-evidence");
});

test("bad hash and non-2xx are high", () => {
  const bad = { ...cg, sha256: "xyz", status: 401 };
  const r = groundedness([{ mint: "MintE", evidence: [bad, rpc] }], { referenceTimeMs: REF });
  const codes = r.findings.map((f) => f.code);
  assert.ok(codes.includes("bad-hash"));
  assert.ok(codes.includes("non-2xx-evidence"));
});

test("stale evidence warns but stays grounded", () => {
  const old = { ...cg, fetchedAt: "2026-12-13T05:00:00Z" };
  const r = groundedness([{ mint: "MintF", evidence: [old, rpc] }], { referenceTimeMs: REF });
  assert.equal(r.counts.watch, 1);
  assert.equal(r.grounded, 1);
  assert.match(r.verdict, /freshness warnings/);
});

test("cached evidence is info only", () => {
  const r = groundedness([{ mint: "MintG", evidence: [{ ...cg, cached: true }, rpc] }], { referenceTimeMs: REF });
  assert.equal(r.counts.info, 1);
  assert.equal(r.grounded, 1);
});

test("empty wallet is unknown, never clean", () => {
  const r = groundedness([], { referenceTimeMs: REF });
  assert.equal(r.groundedShare, null);
  assert.match(r.verdict, /unknown/);
});

test("value share weights by priced value, unpriced excluded", () => {
  const r = groundedness([good, { mint: "MintH", valueUsd: 300, evidence: [] }, { mint: "MintI", evidence: [cg, rpc] }], { referenceTimeMs: REF });
  assert.equal(r.groundedValueShare, 0.25);
  assert.equal(r.grounded, 2);
});

test("findings sort critical first and memo renders", () => {
  const r = groundedness([{ mint: "MintJ", evidence: [{ ...cg, cached: true }, rpc] }, { mint: "MintK", evidence: [] }], { referenceTimeMs: REF });
  assert.equal(r.findings[0].severity, "critical");
  const lines = groundedMemoLines(r);
  assert.ok(lines.some((l) => l.includes("Groundedness")));
  assert.ok(lines.some((l) => l.includes("[critical] MintK")));
});

test("deterministic: same input, same output", () => {
  const a = groundedness([good], { referenceTimeMs: REF });
  const b = groundedness([good], { referenceTimeMs: REF });
  assert.deepEqual(a, b);
});
