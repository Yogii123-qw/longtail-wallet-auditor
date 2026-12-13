import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildEvidenceManifest,
  verifyEvidenceManifest,
  merkleRoot,
  leafHash,
} from "../src/manifest.js";
import { sha256Hex } from "../src/evidence.js";

// Fixtures only. These records stand in for upstream responses in tests;
// they are never presented as live data.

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
];

test("manifest verifies against its own records", () => {
  const manifest = buildEvidenceManifest({
    wallet: "WalletFixture",
    finishedAt: "2026-12-13T00:01:00.000Z",
    evidence: sample(),
  });
  assert.equal(manifest.leafCount, 3);
  assert.match(manifest.merkleRoot, /^[0-9a-f]{64}$/);
  assert.match(manifest.manifestHash, /^[0-9a-f]{64}$/);
  assert.deepEqual(verifyEvidenceManifest(manifest), { ok: true, errors: [] });
});

test("root is independent of fetch completion order", () => {
  const a = buildEvidenceManifest({ wallet: "W", finishedAt: "T", evidence: sample() });
  const b = buildEvidenceManifest({
    wallet: "W",
    finishedAt: "T",
    evidence: [...sample()].reverse(),
  });
  assert.equal(a.merkleRoot, b.merkleRoot);
  assert.equal(a.manifestHash, b.manifestHash);
});

test("duplicate evidence records collapse to one leaf", () => {
  const evidence = [...sample(), ev("getBalance", "balance-body")];
  const manifest = buildEvidenceManifest({ wallet: "W", finishedAt: "T", evidence });
  assert.equal(manifest.leafCount, 3);
});

test("editing any field after the audit breaks verification", () => {
  const manifest = buildEvidenceManifest({
    wallet: "W",
    finishedAt: "T",
    evidence: sample(),
  });
  const tampered = JSON.parse(JSON.stringify(manifest));
  tampered.leaves[0].status = 500;
  const verdict = verifyEvidenceManifest(tampered);
  assert.equal(verdict.ok, false);
  assert.ok(verdict.errors.length >= 1);
});

test("removing a leaf breaks verification", () => {
  const manifest = buildEvidenceManifest({
    wallet: "W",
    finishedAt: "T",
    evidence: sample(),
  });
  const tampered = JSON.parse(JSON.stringify(manifest));
  tampered.leaves.pop();
  tampered.leafCount = tampered.leaves.length;
  assert.equal(verifyEvidenceManifest(tampered).ok, false);
});

test("empty evidence set has a defined root and verifies", () => {
  const manifest = buildEvidenceManifest({ wallet: "W", finishedAt: "T", evidence: [] });
  assert.equal(manifest.leafCount, 0);
  assert.equal(manifest.merkleRoot, sha256Hex(""));
  assert.equal(verifyEvidenceManifest(manifest).ok, true);
});

test("single leaf root equals the leaf hash", () => {
  const record = ev("getBalance", "x");
  assert.equal(merkleRoot([leafHash(record)]), leafHash(record));
});
