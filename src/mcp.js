// Model Context Protocol server core, zero dependencies.
// Newline-delimited JSON-RPC 2.0 over stdio, the transport MCP clients
// use for local servers. Read-only tools only: no wallet connection, no
// signing, no transaction path, and no API key accepted as an argument.
// The key stays in the server environment, exactly as in server.js.
import { WEIGHTS, riskBand } from "./scoring.js";
import { portfolioSummary, priorityQueue } from "./portfolio.js";
import { concentrationLabel } from "./concentration.js";
import { holderCliff, exitStress } from "./exit.js";
import { verifyEvidenceManifest } from "./manifest.js";
import { isValidSolanaAddress } from "./base58.js";
import { authorityDrift } from "./drift.js";
import { groundedness } from "./grounded.js";

export const MCP_PROTOCOL_VERSION = "2024-11-05";
export const MCP_MAX_LINE_BYTES = 256 * 1024;

const READ_ONLY = { readOnlyHint: true, destructiveHint: false };
// Offline tools are idempotent and closed-world. audit_wallet reads live
// chain and market data, so it is neither: same address, later answer.
const OFFLINE = { ...READ_ONLY, idempotentHint: true, openWorldHint: false };

export const MCP_TOOLS = [
  {
    name: "audit_wallet",
    annotations: { ...READ_ONLY, idempotentHint: false, openWorldHint: true },
    description:
      "Audit a public Solana wallet address read-only. Ranks long tail tokens by deterministic risk score with CoinGecko onchain data, holder cliff, and a hashed evidence manifest. No wallet connection or signing.",
    inputSchema: {
      type: "object",
      properties: {
        address: { type: "string", description: "Public Solana wallet address, base58, 32 bytes." },
      },
      required: ["address"],
      additionalProperties: false,
    },
  },
  {
    name: "explain_scoring",
    annotations: OFFLINE,
    description:
      "Return the fixed risk score weights and honesty rules. Missing data lowers coverage and is never treated as zero. Fewer than three components means not scored.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "holder_cliff",
    annotations: OFFLINE,
    description:
      "Compute top ten holder value in USD against pool reserve in USD from measured inputs. Missing or out-of-range input returns null, never a guessed multiple.",
    inputSchema: {
      type: "object",
      properties: {
        top10Percent: { type: "number", minimum: 0, maximum: 100 },
        marketCapUsd: { type: "number", minimum: 0 },
        reserveUsd: { type: "number", exclusiveMinimum: 0 },
      },
      required: ["top10Percent", "marketCapUsd", "reserveUsd"],
      additionalProperties: false,
    },
  },
  {
    name: "verify_manifest",
    annotations: OFFLINE,
    description:
      "Verify an evidence manifest offline by recomputing every leaf, the Merkle root, and the manifest hash. Names each mismatch.",
    inputSchema: {
      type: "object",
      properties: { manifest: { type: "object" } },
      required: ["manifest"],
      additionalProperties: false,
    },
  },
  {
    name: "authority_drift",
    annotations: OFFLINE,
    description:
      "Compare token rows from two audits of the same wallet, offline. Flags mint or freeze authority added, changed, or revoked, new Token-2022 control extensions, and top-10 concentration surges. Missing chain data counts as unknown, never as clean. Duplicate mints on either side are refused, never double counted, and a top10Hhi outside 0 to 10000 is refused rather than read as a surge. No network call.",
    inputSchema: {
      type: "object",
      properties: {
        before: { type: "array", maxItems: 100, items: { type: "object" } },
        after: { type: "array", maxItems: 100, items: { type: "object" } },
      },
      required: ["before", "after"],
      additionalProperties: false,
    },
  },
  {
    name: "check_first",
    annotations: OFFLINE,
    description:
      "Roll up token rows from one audit offline and order up to five tokens to inspect first by urgency, score plus active mint and freeze authority, with reasons stated. Bands and concentration labels are derived from the measured values, missing data is counted unknown, duplicate mints are refused rather than double counted, and the queue is an inspection order, not trade advice. No network call.",
    inputSchema: {
      type: "object",
      properties: {
        tokens: { type: "array", maxItems: 100, items: { type: "object" } },
      },
      required: ["tokens"],
      additionalProperties: false,
    },
  },
  {
    name: "exit_stress",
    annotations: OFFLINE,
    description:
      "Stress exit liquidity offline from token rows of one audit: position value in USD against pool reserve in USD, days to exit at 10 percent of 24 hour volume, and trapped value share. Missing value or reserve data is counted unknown, never guessed; a position with no recorded volume is flagged noVolume instead of a fake day count. Duplicate mints and negative or control-character rows are refused. Inspection aid, not trade advice. No network call.",
    inputSchema: {
      type: "object",
      properties: {
        tokens: { type: "array", maxItems: 100, items: { type: "object" } },
      },
      required: ["tokens"],
      additionalProperties: false,
    },
  },
  {
    name: "verify_groundedness",
    annotations: OFFLINE,
    description:
      "Verify offline that every figure in token rows from one audit traces to hashed evidence: a CoinGecko or GeckoTerminal record and a Solana record per token, valid SHA-256, 2xx status, and freshness against an explicit referenceTimeMs, which is required so stale evidence cannot pass by omission. Source names must open the record, so a spoofed substring source does not count. Duplicate mints, negative valueUsd, and control characters are refused. Missing evidence is ungrounded, never guessed. No network call.",
    inputSchema: {
      type: "object",
      properties: {
        tokens: { type: "array", maxItems: 100, items: { type: "object" } },
        referenceTimeMs: { type: "number", exclusiveMinimum: 0 },
        maxAgeMs: { type: "number", minimum: 1000, maximum: 86400000 },
      },
      required: ["tokens", "referenceTimeMs"],
      additionalProperties: false,
    },
  },
];

function toolResult(value) {
  return {
    content: [{ type: "text", text: JSON.stringify(value) }],
    structuredContent: value,
    isError: false,
  };
}

function toolError(message) {
  return { content: [{ type: "text", text: message }], isError: true };
}

async function callTool(name, args, audit) {
  if (!args || typeof args !== "object" || Array.isArray(args)) {
    return toolError("arguments must be an object");
  }
  if (name === "explain_scoring") {
    return toolResult({
      weights: WEIGHTS,
      range: "0 to 100, higher means riskier",
      missingData: "null component, lower coverage, never zero",
      minimumComponents: 3,
      note: "Triage heuristic, not a safety guarantee and not financial advice.",
    });
  }
  if (name === "holder_cliff") {
    const result = holderCliff(args);
    return toolResult({ holderCliff: result, unit: "USD", unknown: result === null });
  }
  if (name === "verify_manifest") {
    if (!args.manifest || typeof args.manifest !== "object") {
      return toolError("manifest must be an object");
    }
    return toolResult(verifyEvidenceManifest(args.manifest));
  }
  if (name === "authority_drift") {
    const clean = (rows) => {
      if (!Array.isArray(rows) || rows.length > 100) return null;
      const out = [];
      const seen = new Set();
      for (const row of rows) {
        if (!row || typeof row !== "object" || Array.isArray(row)) return null;
        if (typeof row.mint !== "string" || !row.mint || row.mint.length > 64 || /[\u0000-\u001f\u007f]/.test(row.mint)) return null;
        // One audit row per mint: a duplicate would double count drift
        // findings and the drift index, and merging conflicting rows
        // would be a guess, so the input is refused instead.
        if (seen.has(row.mint)) return null;
        seen.add(row.mint);
        const chain = row.chain ?? null;
        if (chain !== null && (typeof chain !== "object" || Array.isArray(chain))) return null;
        // Parity with check_first: free text cannot forge lines in an
        // agent transcript. The symbol is cleaned the same way, while
        // an authority or extension name carrying control characters
        // is refused, because cleaning it could merge two distinct
        // addresses into one.
        const hasControl = (v) => /[\u0000-\u001f\u007f]/.test(v);
        const ext = chain?.extensions ?? [];
        if (!Array.isArray(ext) || ext.length > 32 || ext.some((e) => typeof e !== "string" || e.length > 64 || hasControl(e))) return null;
        const auth = (v) =>
          v == null ? null : typeof v === "string" && v.length <= 64 && !hasControl(v) ? v : undefined;
        const mintAuthority = auth(chain?.mintAuthority);
        const freezeAuthority = auth(chain?.freezeAuthority);
        if (mintAuthority === undefined || freezeAuthority === undefined) return null;
        // A present top10Hhi must be a measured HHI, 0 to 10000, the
        // same range check_first enforces. An absent one stays
        // unknown, but an impossible one is refused instead of
        // reading as a concentration surge.
        const hhi = row.concentration?.top10Hhi;
        if (hhi != null && (typeof hhi !== "number" || !Number.isFinite(hhi) || hhi < 0 || hhi > 10000)) return null;
        const symbol =
          typeof row.symbol === "string"
            ? row.symbol.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 32) || null
            : null;
        out.push({
          mint: row.mint,
          symbol,
          chain: chain === null ? null : { mintAuthority, freezeAuthority, extensions: ext },
          concentration: hhi == null ? null : { top10Hhi: hhi },
        });
      }
      return out;
    };
    const before = clean(args.before);
    const after = clean(args.after);
    if (!before || !after) {
      return toolError("before and after must be arrays of at most 100 token rows, each with a mint string");
    }
    return toolResult({ drift: authorityDrift(before, after), offline: true });
  }
  if (name === "check_first") {
    // Rows come from an audit the caller already ran. Every field is
    // range-checked before computing, labels are derived from measured
    // values so a spoofed band cannot soften the queue, and free text
    // is stripped of control characters so a hostile symbol or flag
    // cannot forge lines in an agent transcript.
    const cleanText = (v, max) =>
      typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, max) || null : null;
    const numOrNull = (v, min, max) =>
      v == null ? null : typeof v === "number" && Number.isFinite(v) && v >= min && v <= max ? v : undefined;
    if (!Array.isArray(args.tokens) || args.tokens.length > 100) {
      return toolError("tokens must be an array of at most 100 token rows, each with a mint string");
    }
    const clean = [];
    const seen = new Set();
    for (const row of args.tokens) {
      if (!row || typeof row !== "object" || Array.isArray(row)) return toolError("tokens must be an array of at most 100 token rows, each with a mint string");
      if (typeof row.mint !== "string" || !row.mint || row.mint.length > 64 || /[\u0000-\u001f\u007f]/.test(row.mint)) return toolError("tokens must be an array of at most 100 token rows, each with a mint string");
      // One audit row per mint: a duplicate would double count the
      // rollup value and queue the same token twice, and merging
      // conflicting rows would be a guess, so refuse the input.
      if (seen.has(row.mint)) return toolError("tokens must contain one row per mint, duplicate mint refused");
      seen.add(row.mint);
      const score = numOrNull(row.score, 0, 100);
      const valueUsd = numOrNull(row.valueUsd, 0, Number.MAX_SAFE_INTEGER);
      const reserveUsd = numOrNull(row.reserveUsd, 0, Number.MAX_SAFE_INTEGER);
      const top10Percent = numOrNull(row.top10Percent, 0, 100);
      if ([score, valueUsd, reserveUsd, top10Percent].includes(undefined)) {
        return toolError("token score, valueUsd, reserveUsd, and top10Percent must be in range or null");
      }
      const chain = row.chain ?? null;
      if (chain !== null && (typeof chain !== "object" || Array.isArray(chain))) return toolError("token chain must be an object or null");
      const auth = (v) => (v == null ? null : typeof v === "string" && v.length <= 64 && !/[\u0000-\u001f\u007f]/.test(v) ? v : undefined);
      const mintAuthority = auth(chain?.mintAuthority);
      const freezeAuthority = auth(chain?.freezeAuthority);
      if (mintAuthority === undefined || freezeAuthority === undefined) return toolError("token authorities must be strings or null");
      let concentration = null;
      if (row.concentration != null) {
        const hhi = numOrNull(row.concentration.top10Hhi, 0, 10000);
        if (typeof row.concentration !== "object" || Array.isArray(row.concentration) || hhi === undefined || hhi === null) {
          return toolError("token concentration top10Hhi must be 0 to 10000");
        }
        concentration = { top10Hhi: hhi, label: concentrationLabel(hhi) };
      }
      let holderCliff = null;
      if (row.holderCliff != null) {
        const top10ValueUsd = numOrNull(row.holderCliff.top10ValueUsd, 0, Number.MAX_SAFE_INTEGER);
        const reserveMultiple = numOrNull(row.holderCliff.reserveMultiple, 0, Number.MAX_SAFE_INTEGER);
        if (typeof row.holderCliff !== "object" || Array.isArray(row.holderCliff) || !top10ValueUsd && top10ValueUsd !== 0 || reserveMultiple == null) {
          return toolError("token holderCliff needs measured top10ValueUsd and reserveMultiple");
        }
        holderCliff = {
          top10ValueUsd,
          reserveMultiple,
          band: reserveMultiple >= 20 ? "critical" : reserveMultiple >= 5 ? "high" : reserveMultiple >= 1 ? "watch" : "info",
        };
      }
      const rawFlags = row.flags ?? [];
      if (!Array.isArray(rawFlags) || rawFlags.length > 8 || rawFlags.some((f) => typeof f !== "string")) {
        return toolError("token flags must be at most 8 strings");
      }
      clean.push({
        mint: row.mint,
        symbol: cleanText(row.symbol, 32),
        score,
        band: riskBand(score),
        valueUsd,
        reserveUsd,
        top10Percent,
        concentration,
        holderCliff,
        chain: chain === null ? null : { mintAuthority, freezeAuthority },
        flags: rawFlags.map((f) => cleanText(f, 120)).filter(Boolean),
      });
    }
    return toolResult({
      summary: portfolioSummary(clean),
      queue: priorityQueue(clean),
      offline: true,
      note: "Inspection order, not trade advice. Missing data is counted unknown, never estimated.",
    });
  }
  if (name === "exit_stress") {
    // Same row discipline as the other offline tools: one row per
    // mint, control characters refused in identifiers and cleaned in
    // the symbol, measured USD fields range-checked before computing.
    // Missing value or reserve stays unknown in the engine; a
    // negative figure is impossible input and is refused, because
    // folding it in would understate trapped value.
    if (!Array.isArray(args.tokens) || args.tokens.length > 100) {
      return toolError("tokens must be an array of at most 100 token rows, each with a mint string");
    }
    const clean = [];
    const seen = new Set();
    for (const row of args.tokens) {
      if (!row || typeof row !== "object" || Array.isArray(row)) return toolError("tokens must be an array of at most 100 token rows, each with a mint string");
      if (typeof row.mint !== "string" || !row.mint || row.mint.length > 64 || /[\u0000-\u001f\u007f]/.test(row.mint)) return toolError("tokens must be an array of at most 100 token rows, each with a mint string");
      if (seen.has(row.mint)) return toolError("tokens must contain one row per mint, duplicate mint refused");
      seen.add(row.mint);
      const numOrNull = (v) =>
        v == null ? null : typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= Number.MAX_SAFE_INTEGER ? v : undefined;
      const valueUsd = numOrNull(row.valueUsd);
      const reserveUsd = numOrNull(row.reserveUsd);
      const volume24hUsd = numOrNull(row.volume24hUsd);
      if ([valueUsd, reserveUsd, volume24hUsd].includes(undefined)) {
        return toolError("token valueUsd, reserveUsd, and volume24hUsd must be non-negative USD figures or null");
      }
      clean.push({
        mint: row.mint,
        symbol: typeof row.symbol === "string" ? row.symbol.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 32) || null : null,
        valueUsd,
        reserveUsd,
        volume24hUsd,
      });
    }
    const report = exitStress(clean);
    // JSON has no Infinity: JSON.stringify would turn a no-volume
    // position into daysToExit null, indistinguishable from missing
    // volume data. Map it to an explicit flag instead.
    report.findings = report.findings.map((f) => ({
      ...f,
      daysToExit: f.daysToExit === Infinity ? null : f.daysToExit,
      noVolume: f.daysToExit === Infinity,
    }));
    return toolResult({
      exitStress: report,
      offline: true,
      unit: "USD",
      participationRate: 0.1,
      note: "Position size against pool reserve and days to exit at 10 percent of daily volume. Missing data is counted unknown, never estimated. Not trade advice.",
    });
  }
  if (name === "verify_groundedness") {
    // Freshness needs an explicit reference time: without one the
    // engine skips the stale check and old evidence could read as
    // fully grounded, so the argument is required and bounded.
    const ref = args.referenceTimeMs;
    const maxAge = args.maxAgeMs ?? 15 * 60 * 1000;
    if (typeof ref !== "number" || !Number.isFinite(ref) || ref <= 0) {
      return toolError("referenceTimeMs must be a positive epoch millisecond number");
    }
    if (typeof maxAge !== "number" || !Number.isFinite(maxAge) || maxAge < 1000 || maxAge > 86400000) {
      return toolError("maxAgeMs must be between 1000 and 86400000");
    }
    if (!Array.isArray(args.tokens) || args.tokens.length > 100) {
      return toolError("tokens must be an array of at most 100 token rows, each with a mint string");
    }
    const clean = [];
    const seen = new Set();
    const hasControl = (v) => /[\u0000-\u001f\u007f]/.test(v);
    for (const row of args.tokens) {
      if (!row || typeof row !== "object" || Array.isArray(row)) return toolError("tokens must be an array of at most 100 token rows, each with a mint string");
      if (typeof row.mint !== "string" || !row.mint || row.mint.length > 64 || hasControl(row.mint)) return toolError("tokens must be an array of at most 100 token rows, each with a mint string");
      if (seen.has(row.mint)) return toolError("tokens must contain one row per mint, duplicate mint refused");
      seen.add(row.mint);
      const valueUsd = row.valueUsd ?? null;
      if (valueUsd !== null && (typeof valueUsd !== "number" || !Number.isFinite(valueUsd) || valueUsd < 0 || valueUsd > Number.MAX_SAFE_INTEGER)) {
        return toolError("token valueUsd must be a non-negative USD figure or null");
      }
      const rawEvidence = row.evidence ?? [];
      if (!Array.isArray(rawEvidence) || rawEvidence.length > 32) {
        return toolError("token evidence must be an array of at most 32 records");
      }
      const evidence = [];
      for (const rec of rawEvidence) {
        if (!rec || typeof rec !== "object" || Array.isArray(rec)) return toolError("token evidence records must be objects");
        const text = (v, max) => (v == null ? "" : typeof v === "string" && v.length <= max && !hasControl(v) ? v : undefined);
        const source = text(rec.source, 80);
        const endpoint = text(rec.endpoint, 300);
        const fetchedAt = text(rec.fetchedAt, 40);
        const sha256 = text(rec.sha256, 128);
        if ([source, endpoint, fetchedAt, sha256].includes(undefined)) {
          return toolError("evidence source, endpoint, fetchedAt, and sha256 must be bounded strings without control characters");
        }
        const status = rec.status ?? null;
        if (status !== null && (typeof status !== "number" || !Number.isFinite(status))) {
          return toolError("evidence status must be a number or null");
        }
        evidence.push({ source, endpoint, fetchedAt, sha256, status, cached: rec.cached === true });
      }
      clean.push({ mint: row.mint, valueUsd, evidence });
    }
    return toolResult({
      groundedness: groundedness(clean, { referenceTimeMs: ref, maxAgeMs: maxAge }),
      offline: true,
      unit: "USD",
      note: "Evidence trace check only. A grounded figure traces to hashed upstream responses; it is not a safety guarantee and not trade advice.",
    });
  }
  if (name === "audit_wallet") {
    if (typeof args.address !== "string" || !isValidSolanaAddress(args.address)) {
      return toolError("address must be a valid 32 byte base58 Solana public key");
    }
    if (typeof audit !== "function") {
      return toolError("audit is not configured on this server");
    }
    try {
      return toolResult(await audit(args.address));
    } catch (err) {
      return toolError(`audit failed: ${err?.code ?? err?.message ?? "unknown error"}`);
    }
  }
  return null;
}

// Returns a JSON-RPC response object, or null for notifications.
export async function handleMcpMessage(message, { audit } = {}) {
  if (!message || typeof message !== "object" || Array.isArray(message)) {
    return { jsonrpc: "2.0", id: null, error: { code: -32600, message: "Invalid Request" } };
  }
  const { id, method, params } = message;
  const isNotification = id === undefined;
  const reply = (result) => (isNotification ? null : { jsonrpc: "2.0", id, result });
  const fail = (code, text) =>
    isNotification ? null : { jsonrpc: "2.0", id: id ?? null, error: { code, message: text } };

  if (typeof method !== "string") return fail(-32600, "Invalid Request");
  if (method === "initialize") {
    return reply({
      protocolVersion: MCP_PROTOCOL_VERSION,
      capabilities: { tools: {} },
      serverInfo: { name: "longtail-wallet-auditor", version: "0.1.0" },
      instructions:
        "Read-only Solana wallet audit powered by CoinGecko onchain data. No wallet connection, no signing, no transactions.",
    });
  }
  if (method === "notifications/initialized" || method === "notifications/cancelled") return null;
  if (method === "ping") return reply({});
  if (method === "tools/list") return reply({ tools: MCP_TOOLS });
  if (method === "tools/call") {
    if (!params || typeof params.name !== "string") return fail(-32602, "Invalid params");
    const result = await callTool(params.name, params.arguments ?? {}, audit);
    if (result === null) return fail(-32602, `Unknown tool: ${params.name}`);
    return reply(result);
  }
  return fail(-32601, `Method not found: ${method}`);
}

export async function handleMcpLine(line, options = {}) {
  if (Buffer.byteLength(line, "utf8") > MCP_MAX_LINE_BYTES) {
    return JSON.stringify({
      jsonrpc: "2.0",
      id: null,
      error: { code: -32600, message: "Request too large" },
    });
  }
  let message;
  try {
    message = JSON.parse(line);
  } catch {
    return JSON.stringify({
      jsonrpc: "2.0",
      id: null,
      error: { code: -32700, message: "Parse error" },
    });
  }
  const response = await handleMcpMessage(message, options);
  return response === null ? null : JSON.stringify(response);
}
