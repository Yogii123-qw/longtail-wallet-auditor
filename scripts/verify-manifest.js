#!/usr/bin/env node
// Offline evidence manifest verification for judges. No API key, no
// network. Usage: npm run verify -- wallet-audit-evidence-manifest.json
// Exit 0 when the manifest verifies, 1 when it does not, 2 on usage or
// file errors.
import { readFileSync } from "node:fs";
import { verifyEvidenceManifest } from "../src/manifest.js";

const path = process.argv[2];
if (!path) {
  console.error("Usage: npm run verify -- <evidence-manifest.json>");
  process.exit(2);
}
let manifest;
try {
  manifest = JSON.parse(readFileSync(path, "utf8"));
} catch (err) {
  console.error(`Cannot read manifest JSON: ${err.message}`);
  process.exit(2);
}
const result = verifyEvidenceManifest(manifest);
console.log(JSON.stringify({
  ok: result.ok,
  errors: result.errors,
  wallet: manifest.wallet ?? null,
  leafCount: manifest.leafCount ?? null,
  merkleRoot: manifest.merkleRoot ?? null,
}, null, 2));
process.exit(result.ok ? 0 : 1);
