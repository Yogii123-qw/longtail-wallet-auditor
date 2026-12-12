import { createHash } from "node:crypto";

export function sha256Hex(text) {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

// One evidence record per upstream response. The endpoint is a path or RPC
// method name only, never a full URL, so keys embedded in URLs cannot leak.
export function evidenceRecord({ source, endpoint, fetchedAt, bodyText, status, cached }) {
  return {
    source,
    endpoint,
    fetchedAt,
    status,
    cached: Boolean(cached),
    sha256: sha256Hex(bodyText ?? ""),
  };
}
