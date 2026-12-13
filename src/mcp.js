// Model Context Protocol server core, zero dependencies.
// Newline-delimited JSON-RPC 2.0 over stdio, the transport MCP clients
// use for local servers. Read-only tools only: no wallet connection, no
// signing, no transaction path, and no API key accepted as an argument.
// The key stays in the server environment, exactly as in server.js.
import { WEIGHTS } from "./scoring.js";
import { holderCliff } from "./exit.js";
import { verifyEvidenceManifest } from "./manifest.js";
import { isValidSolanaAddress } from "./base58.js";
import { authorityDrift } from "./drift.js";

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
      "Compare token rows from two audits of the same wallet, offline. Flags mint or freeze authority added, changed, or revoked, new Token-2022 control extensions, and top-10 concentration surges. Missing chain data counts as unknown, never as clean. No network call.",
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
      for (const row of rows) {
        if (!row || typeof row !== "object" || Array.isArray(row)) return null;
        if (typeof row.mint !== "string" || !row.mint || row.mint.length > 64) return null;
        const chain = row.chain ?? null;
        if (chain !== null && (typeof chain !== "object" || Array.isArray(chain))) return null;
        const ext = chain?.extensions ?? [];
        if (!Array.isArray(ext) || ext.length > 32 || ext.some((e) => typeof e !== "string" || e.length > 64)) return null;
        const auth = (v) => (v == null ? null : typeof v === "string" && v.length <= 64 ? v : undefined);
        const mintAuthority = auth(chain?.mintAuthority);
        const freezeAuthority = auth(chain?.freezeAuthority);
        if (mintAuthority === undefined || freezeAuthority === undefined) return null;
        const hhi = row.concentration?.top10Hhi;
        out.push({
          mint: row.mint,
          symbol: typeof row.symbol === "string" ? row.symbol.slice(0, 32) : null,
          chain: chain === null ? null : { mintAuthority, freezeAuthority, extensions: ext },
          concentration: typeof hhi === "number" && Number.isFinite(hhi) ? { top10Hhi: hhi } : null,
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
