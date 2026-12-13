import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildEvidenceManifest } from "../src/manifest.js";

// Fixture manifest only, built from labeled fixture evidence.
function fixtureManifest() {
  return buildEvidenceManifest({
    wallet: "11111111111111111111111111111111",
    finishedAt: "2026-12-13T00:00:00.000Z",
    evidence: [{
      source: "test fixture", endpoint: "getBalance",
      fetchedAt: "2026-12-13T00:00:00.000Z", status: 200,
      cached: false, sha256: "0".repeat(64),
    }],
  });
}

function runVerify(path) {
  try {
    const out = execFileSync("node", ["scripts/verify-manifest.js", path], { encoding: "utf8" });
    return { code: 0, out };
  } catch (err) {
    return { code: err.status, out: String(err.stdout ?? "") + String(err.stderr ?? "") };
  }
}

test("verify CLI accepts a clean manifest with exit 0", () => {
  const dir = mkdtempSync(join(tmpdir(), "verify-"));
  const path = join(dir, "manifest.json");
  writeFileSync(path, JSON.stringify(fixtureManifest()));
  const { code, out } = runVerify(path);
  assert.equal(code, 0);
  assert.equal(JSON.parse(out).ok, true);
});

test("verify CLI rejects a tampered manifest with exit 1", () => {
  const dir = mkdtempSync(join(tmpdir(), "verify-"));
  const path = join(dir, "manifest.json");
  const manifest = fixtureManifest();
  manifest.leaves[0].status = 500;
  writeFileSync(path, JSON.stringify(manifest));
  const { code, out } = runVerify(path);
  assert.equal(code, 1);
  assert.equal(JSON.parse(out).ok, false);
});

test("verify CLI reports a missing file with exit 2", () => {
  assert.equal(runVerify("/nonexistent/manifest.json").code, 2);
});
