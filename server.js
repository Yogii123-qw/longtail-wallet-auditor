import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { createSolanaClient, DEFAULT_RPC_URL } from "./src/solana.js";
import { createCoinGeckoClient, DEFAULT_API_BASE, DEFAULT_KEY_HEADER } from "./src/coingecko.js";
import { auditWallet } from "./src/audit.js";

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
};

const auditHits = new Map();
function rateLimited(ip) {
  const nowMs = Date.now();
  const windowMs = 60 * 60 * 1000;
  const hits = (auditHits.get(ip) ?? []).filter((t) => nowMs - t < windowMs);
  if (hits.length >= 30) return true;
  hits.push(nowMs);
  auditHits.set(ip, hits);
  return false;
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
  });
  res.end(body);
}

async function readJsonBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 256 * 1024) throw new Error("Request body too large");
    chunks.push(chunk);
  }
  if (chunks.length === 0) return {};
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

export async function handler(req, res) {
  res.setHeader("x-content-type-options", "nosniff");
  res.setHeader("referrer-policy", "no-referrer");
  res.setHeader(
    "content-security-policy",
    "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'self'",
  );
  const url = new URL(req.url, "http://localhost");

  try {
    if (url.pathname === "/api/health" && req.method === "GET") {
      sendJson(res, 200, {
        ok: true,
        service: "longtail-wallet-auditor",
        coingeckoConnected: coingecko.connected,
        solanaRpcHost: solana.rpcHost,
        timeUtc: new Date().toISOString(),
      });
      return;
    }

    if (url.pathname === "/api/audit" && req.method === "POST") {
      if (rateLimited(req.socket.remoteAddress ?? "unknown")) {
        sendJson(res, 429, { ok: false, error: "Too many audits from this address. Try again later." });
        return;
      }
      const body = await readJsonBody(req);
      try {
        const result = await auditWallet(body.address, {
          solana,
          coingecko,
          snapshot: body.snapshot ?? null,
        });
        sendJson(res, 200, { ok: true, result });
      } catch (err) {
        const status = err.code === "invalid_address" ? 400 : 502;
        sendJson(res, status, { ok: false, error: err.message });
      }
      return;
    }

    if (req.method !== "GET") {
      sendJson(res, 405, { ok: false, error: "Method not allowed" });
      return;
    }

    const relative = url.pathname === "/" ? "index.html" : url.pathname.slice(1);
    const filePath = normalize(join(publicDir, relative));
    if (!filePath.startsWith(publicDir)) {
      sendJson(res, 404, { ok: false, error: "Not found" });
      return;
    }
    try {
      const content = await readFile(filePath);
      res.writeHead(200, {
        "content-type": MIME[extname(filePath)] ?? "application/octet-stream",
        "cache-control": "no-cache",
      });
      res.end(content);
    } catch {
      sendJson(res, 404, { ok: false, error: "Not found" });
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
