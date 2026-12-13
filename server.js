import { createServer } from "node:http";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { extname, join, normalize, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { createSolanaClient, DEFAULT_RPC_URL } from "./src/solana.js";
import { createCoinGeckoClient, DEFAULT_API_BASE, DEFAULT_KEY_HEADER } from "./src/coingecko.js";
import { auditWallet } from "./src/audit.js";
import { handleMcpMessage } from "./src/mcp.js";

const rootDir = fileURLToPath(new URL(".", import.meta.url));
const publicDir = join(rootDir, "public");
const port = Number(process.env.PORT || 3000);

const solana = createSolanaClient({ rpcUrl: process.env.SOLANA_RPC_URL || DEFAULT_RPC_URL });
const coingecko = createCoinGeckoClient({
  apiKey: process.env.COINGECKO_API_KEY || "",
  apiBase: process.env.COINGECKO_API_BASE || DEFAULT_API_BASE,
  keyHeader: process.env.COINGECKO_API_KEY_HEADER || DEFAULT_KEY_HEADER,
});

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".webmanifest": "application/manifest+json",
};

export const FEATURES = [
  "risk-score",
  "evidence-manifest",
  "in-page-verify",
  "csv-export",
  "snapshot-diff",
  "drift-exit-grounded",
  "copy-receipt",
  "print-report",
  "share-card",
  "fail-closed-scoring",
  "keyboard-access",
  "honest-audit-errors",
  "result-freshness",
  "holder-cliff",
  "build-stamp",
  "api-error-shape",
  "asset-validators",
  "mcp-server",
  "mcp-http",
  "mcp-exit-stress",
  "mcp-verify-groundedness",
  "holder-share-validation",
  "usd-validation",
  "range-validation",
  "holder-row-validation",
  "holders-timestamp-validation",
  "lamports-validation",
  "holder-count-validation",
];

const auditHits = new Map();
const RATE_LIMIT = 30;
const RATE_WINDOW_MS = 60 * 60 * 1000;
const RATE_MAX_KEYS = 10000;

// Behind the Vercel proxy every judge would otherwise share the proxy
// socket address and one 30 per hour bucket. The platform sets
// x-forwarded-for, so the first hop is the visitor. Locally the header
// is only a rate-limit key, never an identity or an authorization input.
function clientKey(req) {
  const forwarded = req.headers?.["x-forwarded-for"];
  const first = Array.isArray(forwarded) ? forwarded[0] : forwarded;
  if (typeof first === "string") {
    const hop = first.split(",")[0].trim();
    if (hop && hop.length <= 64 && !/\s/.test(hop)) return hop;
  }
  return req.socket?.remoteAddress ?? "unknown";
}

// Returns null when the audit may proceed, else whole seconds until
// the oldest hit leaves the window, so a 429 can carry Retry-After.
function rateLimited(ip) {
  const nowMs = Date.now();
  const hits = (auditHits.get(ip) ?? []).filter((t) => nowMs - t < RATE_WINDOW_MS);
  if (hits.length >= RATE_LIMIT) {
    auditHits.set(ip, hits);
    return Math.max(1, Math.ceil((hits[0] + RATE_WINDOW_MS - nowMs) / 1000));
  }
  hits.push(nowMs);
  auditHits.delete(ip);
  auditHits.set(ip, hits);
  while (auditHits.size > RATE_MAX_KEYS) {
    auditHits.delete(auditHits.keys().next().value);
  }
  return null;
}

function sendJson(res, status, payload, headOnly = false, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(body),
    "cache-control": "no-store",
    ...extraHeaders,
  });
  res.end(headOnly ? undefined : body);
}

async function readJsonBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 256 * 1024) {
      const err = new Error("Request body too large");
      err.code = "body_too_large";
      throw err;
    }
    chunks.push(chunk);
  }
  if (chunks.length === 0) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    const err = new Error("Request body is not valid JSON");
    err.code = "invalid_json";
    throw err;
  }
}

export async function handler(req, res) {
  res.setHeader("x-content-type-options", "nosniff");
  res.setHeader("referrer-policy", "no-referrer");
  res.setHeader(
    "content-security-policy",
    "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'; object-src 'none'",
  );
  const url = new URL(req.url, "http://localhost");

  try {
    const headOnly = req.method === "HEAD";
    // A wrong method on a known route is a 405 naming the allowed
    // methods, never a static-file 404 that reads as a missing route.
    const methodNotAllowed = (allow) => {
      sendJson(res, 405, { ok: false, code: "method_not_allowed", error: "Method not allowed" }, headOnly, { allow });
    };
    if (url.pathname === "/api/health" && req.method !== "GET" && !headOnly) {
      methodNotAllowed("GET, HEAD");
      return;
    }
    if (url.pathname === "/api/audit" && req.method !== "POST") {
      methodNotAllowed("POST");
      return;
    }
    if (url.pathname === "/api/mcp" && req.method !== "POST") {
      methodNotAllowed("POST");
      return;
    }
    if (url.pathname === "/api/health" && (req.method === "GET" || headOnly)) {
      sendJson(res, 200, {
        ok: true,
        service: "longtail-wallet-auditor",
        version: "0.1.0",
        commit: process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) ?? null,
        features: FEATURES,
        coingeckoConnected: coingecko.connected,
        solanaRpcHost: solana.rpcHost,
        timeUtc: new Date().toISOString(),
      }, headOnly);
      return;
    }

    if (url.pathname === "/api/audit" && req.method === "POST") {
      // Only a JSON body is an audit request. Refusing other media
      // types before the rate bucket keeps simple-request junk from
      // burning a visitor quota and from reaching the JSON parser.
      const mediaType = String(req.headers?.["content-type"] ?? "").split(";")[0].trim().toLowerCase();
      if (mediaType !== "application/json") {
        sendJson(res, 415, { ok: false, code: "unsupported_media_type", error: "Audit requests must send application/json." });
        return;
      }
      const retryAfterSec = rateLimited(clientKey(req));
      if (retryAfterSec !== null) {
        sendJson(res, 429, { ok: false, code: "rate_limited", error: "Too many audits from this address. Try again later." }, false, { "retry-after": String(retryAfterSec) });
        return;
      }
      let body;
      try {
        body = await readJsonBody(req);
      } catch (err) {
        const status = err.code === "body_too_large" ? 413 : 400;
        sendJson(res, status, { ok: false, code: err.code ?? "bad_request", error: err.message });
        return;
      }
      // A client shape mistake is a 400, never a 502 that leaks an
      // internal TypeError message. A malformed snapshot must also be
      // refused here instead of silently diffing against nothing.
      const isObject = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
      if (!isObject(body)) {
        sendJson(res, 400, { ok: false, code: "invalid_body", error: "Request body must be a JSON object." });
        return;
      }
      const snapshot = body.snapshot ?? null;
      const snapshotOk = snapshot === null || (isObject(snapshot) &&
        (snapshot.tokens === undefined ||
          (Array.isArray(snapshot.tokens) &&
            snapshot.tokens.every((t) => isObject(t) && typeof t.mint === "string"))));
      if (!snapshotOk) {
        sendJson(res, 400, { ok: false, code: "invalid_snapshot", error: "Snapshot must be an object whose tokens are objects with a mint string." });
        return;
      }
      try {
        const result = await auditWallet(body.address, {
          solana,
          coingecko,
          snapshot,
        });
        sendJson(res, 200, { ok: true, result });
      } catch (err) {
        const status = err.code === "invalid_address" ? 400 : 502;
        sendJson(res, status, { ok: false, code: err.code ?? "upstream_error", error: err.message });
      }
      return;
    }

    // The same read-only MCP tools over HTTP, so a judge or an AI
    // agent can call tools/list and tools/call on the live demo
    // without cloning the repo. One JSON-RPC message per POST.
    // audit_wallet shares the audit rate bucket, so this route is
    // never a way around the limit, and the API key stays in the
    // server environment, never an argument.
    if (url.pathname === "/api/mcp" && req.method === "POST") {
      const mediaType = String(req.headers?.["content-type"] ?? "").split(";")[0].trim().toLowerCase();
      if (mediaType !== "application/json") {
        sendJson(res, 415, { ok: false, code: "unsupported_media_type", error: "MCP requests must send application/json." });
        return;
      }
      let body;
      try {
        body = await readJsonBody(req);
      } catch (err) {
        if (err.code === "body_too_large") {
          sendJson(res, 413, { ok: false, code: err.code, error: err.message });
        } else {
          sendJson(res, 400, { jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } });
        }
        return;
      }
      const isAuditCall = body?.method === "tools/call" && body?.params?.name === "audit_wallet";
      if (isAuditCall) {
        const retryAfterSec = rateLimited(clientKey(req));
        if (retryAfterSec !== null) {
          sendJson(res, 429, { ok: false, code: "rate_limited", error: "Too many audits from this address. Try again later." }, false, { "retry-after": String(retryAfterSec) });
          return;
        }
      }
      const response = await handleMcpMessage(body, {
        audit: (address) => auditWallet(address, { solana, coingecko, snapshot: null }),
      });
      if (response === null) {
        res.writeHead(202, { "cache-control": "no-store" });
        res.end();
        return;
      }
      sendJson(res, 200, response);
      return;
    }

    // An unknown API route is a JSON 404 with the same code shape as
    // every other API error, for any method. Falling through to the
    // static handler read as a missing file, and a trailing slash on
    // a known route landed there too.
    if (url.pathname === "/api" || url.pathname.startsWith("/api/")) {
      sendJson(res, 404, { ok: false, code: "not_found", error: "Not found" }, headOnly);
      return;
    }

    if (req.method !== "GET" && !headOnly) {
      methodNotAllowed("GET, HEAD");
      return;
    }

    let pathname;
    try {
      pathname = decodeURIComponent(url.pathname);
    } catch {
      sendJson(res, 400, { ok: false, code: "bad_path", error: "Bad path" }, headOnly);
      return;
    }
    const relative = pathname === "/" ? "index.html"
      : pathname === "/favicon.ico" ? "logo.png"
      : pathname.slice(1);
    const filePath = normalize(join(publicDir, relative));
    if (filePath !== publicDir && !filePath.startsWith(publicDir + sep)) {
      sendJson(res, 404, { ok: false, code: "not_found", error: "Not found" }, headOnly);
      return;
    }
    try {
      const content = await readFile(filePath);
      // must-revalidate needs a validator, or every revalidation
      // downloads the full body again. A strong content hash lets a
      // matching If-None-Match answer 304 with no body, and any byte
      // change after a redeploy changes the tag.
      const etag = '"' + createHash("sha256").update(content).digest("hex") + '"';
      const cacheControl = extname(filePath) === ".png" ? "public, max-age=3600, must-revalidate" : "no-cache, must-revalidate";
      const ifNoneMatch = String(req.headers?.["if-none-match"] ?? "");
      const matches = ifNoneMatch.split(",").some((tag) => {
        const candidate = tag.trim().replace(/^W\//, "");
        return candidate === "*" || candidate === etag;
      });
      if (matches) {
        res.writeHead(304, { etag, "cache-control": cacheControl });
        res.end();
        return;
      }
      res.writeHead(200, {
        "content-type": MIME[extname(filePath)] ?? "application/octet-stream",
        "content-length": content.length,
        etag,
        // Unhashed images may sit in cache for an hour, then must
        // revalidate. Code and markup are never served stale.
        "cache-control": cacheControl,
      });
      res.end(headOnly ? undefined : content);
    } catch {
      sendJson(res, 404, { ok: false, code: "not_found", error: "Not found" }, headOnly);
    }
  } catch (err) {
    sendJson(res, 500, { ok: false, error: "Internal server error" });
  }
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  const server = createServer(handler);
  server.headersTimeout = 60_000;
  server.requestTimeout = 120_000;
  server.listen(port, () => {
    console.log(`LongTail Wallet Auditor listening on http://localhost:${port}`);
    console.log(`CoinGecko connected: ${coingecko.connected ? "yes" : "no (set COINGECKO_API_KEY)"}`);
  });
}
