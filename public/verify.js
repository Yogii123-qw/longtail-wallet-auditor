"use strict";

// In-browser evidence manifest verification. Loaded before app.js and
// exercised directly by tests/verify-browser.test.js, so the logic a
// judge runs in the page is the logic the tests run. It recomputes
// every leaf, the Merkle root, and the manifest hash with the same
// canonical form as src/manifest.js (sha256-merkle-v1), using
// WebCrypto in the browser. No file leaves the page, no API key is
// needed, and no server round trip is made. A clean result proves
// the evidence set was not changed after the audit. It does not
// prove the upstream data was correct, and it is not a signature.
(function (root) {
  var ALGORITHM = "sha256-merkle-v1";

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

  function manifestHashInput(core) {
    return JSON.stringify({
      algorithm: core.algorithm,
      finishedAt: core.finishedAt,
      leafCount: core.leafCount,
      leaves: core.leaves.map(function (leaf) { return leaf.leaf; }),
      merkleRoot: core.merkleRoot,
      version: core.version,
      wallet: core.wallet,
    });
  }

  async function webCryptoSha256Hex(text) {
    if (!root.crypto || !root.crypto.subtle) {
      throw new Error("WebCrypto is not available in this browser context");
    }
    var bytes = new TextEncoder().encode(text);
    var digest = await root.crypto.subtle.digest("SHA-256", bytes);
    return Array.from(new Uint8Array(digest))
      .map(function (b) { return b.toString(16).padStart(2, "0"); })
      .join("");
  }

  async function merkleRoot(leafHashes, sha256Hex) {
    if (leafHashes.length === 0) return sha256Hex("");
    var level = leafHashes.slice();
    while (level.length > 1) {
      var next = [];
      for (var i = 0; i < level.length; i += 2) {
        var left = level[i];
        var right = i + 1 < level.length ? level[i + 1] : left;
        next.push(await sha256Hex(left + right));
      }
      level = next;
    }
    return level[0];
  }

  // sha256Hex is injectable so tests can pass Node crypto and prove
  // parity with the server verifier on the same manifest bytes.
  async function verifyManifest(manifest, sha256Hex) {
    var hash = typeof sha256Hex === "function" ? sha256Hex : webCryptoSha256Hex;
    if (!manifest || manifest.version !== 1) {
      return { ok: false, errors: ["unsupported manifest version"] };
    }
    var errors = [];
    if (manifest.algorithm !== ALGORITHM) errors.push("unsupported algorithm");
    var leaves = Array.isArray(manifest.leaves) ? manifest.leaves : [];
    if (!Array.isArray(manifest.leaves)) errors.push("leaves is not a list");
    if (manifest.leafCount !== leaves.length) {
      errors.push("leafCount does not match leaves length");
    }
    var recomputed = [];
    for (var i = 0; i < leaves.length; i += 1) {
      var leafHash = await hash(canonicalRecord(leaves[i] || {}));
      recomputed.push(leafHash);
      if (leafHash !== leaves[i].leaf) errors.push("leaf " + i + " hash mismatch");
    }
    if ((await merkleRoot(recomputed, hash)) !== manifest.merkleRoot) {
      errors.push("merkleRoot mismatch");
    }
    var core = {
      algorithm: manifest.algorithm,
      finishedAt: manifest.finishedAt,
      leafCount: manifest.leafCount,
      leaves: leaves,
      merkleRoot: manifest.merkleRoot,
      version: manifest.version,
      wallet: manifest.wallet,
    };
    if ((await hash(manifestHashInput(core))) !== manifest.manifestHash) {
      errors.push("manifestHash mismatch");
    }
    return { ok: errors.length === 0, errors: errors };
  }

  root.ManifestVerify = {
    ALGORITHM: ALGORITHM,
    canonicalRecord: canonicalRecord,
    verifyManifest: verifyManifest,
  };
})(typeof window !== "undefined" ? window : globalThis);
