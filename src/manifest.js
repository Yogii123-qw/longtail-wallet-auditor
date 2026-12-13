import { sha256Hex } from "./evidence.js";

// Tamper-evident evidence manifest, version 1.
//
// Every upstream response already carries an evidence record: source,
// endpoint path or RPC method, UTC fetch time, HTTP status, cache flag,
// and the SHA-256 of the raw response body. This module folds the whole
// set into one Merkle root so a judge can verify, offline and without any
// API key, that no evidence record was added, removed, or edited after
// the audit. Changing any field of any record changes its leaf, the
// root, and the manifest hash.
//
// Canonical form: a leaf is the SHA-256 of the JSON encoding of the six
// evidence fields with keys in alphabetical order. Records are deduped
// on source, endpoint, and body hash, then sorted by that same triple,
// so the root does not depend on fetch completion order. Adjacent leaf
// hashes are paired left to right and hashed as concatenated hex text;
// an odd last leaf is paired with itself. An empty set hashes the empty
// string. The manifest hash covers the version, algorithm, wallet,
// finish time, leaf count, leaf hashes, and root.

export const MANIFEST_ALGORITHM = "sha256-merkle-v1";

function canonicalRecord(ev) {
  return JSON.stringify({
    cached: Boolean(ev.cached),
    endpoint: ev.endpoint,
    fetchedAt: ev.fetchedAt,
    sha256: ev.sha256,
    source: ev.source,
    status: ev.status,
  });
}

export function leafHash(ev) {
  return sha256Hex(canonicalRecord(ev));
}

export function merkleRoot(leafHashes) {
  if (leafHashes.length === 0) return sha256Hex("");
  let level = [...leafHashes];
  while (level.length > 1) {
    const next = [];
    for (let i = 0; i < level.length; i += 2) {
      const left = level[i];
      const right = level[i + 1] ?? left;
      next.push(sha256Hex(left + right));
    }
    level = next;
  }
  return level[0];
}

function dedupeAndSort(evidence) {
  const byKey = new Map();
  for (const ev of evidence ?? []) {
    if (!ev || typeof ev.sha256 !== "string") continue;
    const key = `${ev.source}|${ev.endpoint}|${ev.sha256}`;
    if (!byKey.has(key)) byKey.set(key, ev);
  }
  return [...byKey.values()].sort((a, b) => {
    const ka = `${a.source}|${a.endpoint}|${a.sha256}`;
    const kb = `${b.source}|${b.endpoint}|${b.sha256}`;
    return ka < kb ? -1 : ka > kb ? 1 : 0;
  });
}

function manifestHashOf(core) {
  return sha256Hex(
    JSON.stringify({
      algorithm: core.algorithm,
      finishedAt: core.finishedAt,
      leafCount: core.leafCount,
      leaves: core.leaves.map((leaf) => leaf.leaf),
      merkleRoot: core.merkleRoot,
      version: core.version,
      wallet: core.wallet,
    }),
  );
}

export function buildEvidenceManifest({ wallet, finishedAt, evidence }) {
  const records = dedupeAndSort(evidence);
  const leaves = records.map((ev) => ({
    source: ev.source,
    endpoint: ev.endpoint,
    fetchedAt: ev.fetchedAt,
    status: ev.status,
    cached: Boolean(ev.cached),
    sha256: ev.sha256,
    leaf: leafHash(ev),
  }));
  const core = {
    version: 1,
    algorithm: MANIFEST_ALGORITHM,
    wallet,
    finishedAt,
    leafCount: leaves.length,
    leaves,
    merkleRoot: merkleRoot(leaves.map((leaf) => leaf.leaf)),
  };
  return { ...core, manifestHash: manifestHashOf(core) };
}

// Recompute every leaf, the root, and the manifest hash from the records
// inside the manifest. Returns ok true only when all three match.
export function verifyEvidenceManifest(manifest) {
  const errors = [];
  if (!manifest || manifest.version !== 1) {
    return { ok: false, errors: ["unsupported manifest version"] };
  }
  if (manifest.algorithm !== MANIFEST_ALGORITHM) {
    errors.push("unsupported algorithm");
  }
  const leaves = manifest.leaves ?? [];
  if (manifest.leafCount !== leaves.length) {
    errors.push("leafCount does not match leaves length");
  }
  const recomputed = leaves.map((leaf) => leafHash(leaf));
  recomputed.forEach((hash, index) => {
    if (hash !== leaves[index].leaf) errors.push(`leaf ${index} hash mismatch`);
  });
  if (merkleRoot(recomputed) !== manifest.merkleRoot) {
    errors.push("merkleRoot mismatch");
  }
  if (manifestHashOf(manifest) !== manifest.manifestHash) {
    errors.push("manifestHash mismatch");
  }
  return { ok: errors.length === 0, errors };
}
