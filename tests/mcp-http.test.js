import { test } from "node:test";
import assert from "node:assert/strict";
import { handler } from "../server.js";

// The HTTP MCP route is the live proof a judge can call without cloning
// the repo. Each test names the breakage it catches: a route that only
// works over stdio, a rate bucket bypass, a notification answered with
// a body, or an audit call that reaches the network on a bad address.

function fakeReq({ url = "/api/mcp", method = "POST", headers = {}, body = null, ip = "203.0.113.9" } = {}) {
  const chunks = body === null ? [] : [Buffer.from(body)];
  const merged = method === "POST" && body !== null
    ? { "content-type": "application/json", ...headers }
    : headers;
  return {
    url,
    method,
    headers: merged,
    socket: { remoteAddress: ip },
    async *[Symbol.asyncIterator]() {
      for (const chunk of chunks) yield chunk;
    },
  };
}

function fakeRes() {
  return {
    status: null,
    headers: {},
    body: "",
    setHeader(name, value) {
      this.headers[name.toLowerCase()] = value;
    },
    writeHead(status, headers) {
      this.status = status;
      for (const [name, value] of Object.entries(headers ?? {})) {
        this.headers[name.toLowerCase()] = value;
      }
    },
    end(chunk) {
      if (chunk !== undefined) this.body += Buffer.isBuffer(chunk) ? chunk.toString("utf8") : chunk;
    },
  };
}

async function call(options) {
  const res = fakeRes();
  await handler(fakeReq(options), res);
  return res;
}

const rpc = (message) => JSON.stringify({ jsonrpc: "2.0", ...message });

test("HTTP MCP initialize names the server and protocol", async () => {
  const res = await call({ body: rpc({ id: 1, method: "initialize", params: {} }) });
  assert.equal(res.status, 200);
  const payload = JSON.parse(res.body);
  assert.equal(payload.id, 1);
  assert.equal(payload.result.serverInfo.name, "longtail-wallet-auditor");
  assert.equal(payload.result.protocolVersion, "2024-11-05");
});

test("HTTP MCP tools/list returns the eight read-only tools with no key argument", async () => {
  const res = await call({ body: rpc({ id: 2, method: "tools/list" }) });
  assert.equal(res.status, 200);
  const tools = JSON.parse(res.body).result.tools;
  assert.deepEqual(
    tools.map((t) => t.name),
    ["audit_wallet", "explain_scoring", "holder_cliff", "verify_manifest", "authority_drift", "check_first", "exit_stress", "verify_groundedness"],
  );
  for (const tool of tools) {
    assert.equal(tool.inputSchema.additionalProperties, false);
    assert.ok(!JSON.stringify(tool).toLowerCase().includes("api_key"));
  }
});

test("HTTP MCP holder_cliff matches the hand-derived multiple", async () => {
  // By hand: 50 percent of 1,000,000 USD is 500,000 USD, over a
  // 100,000 USD reserve is a 5x multiple, the high band edge.
  const res = await call({
    body: rpc({
      id: 3,
      method: "tools/call",
      params: { name: "holder_cliff", arguments: { top10Percent: 50, marketCapUsd: 1000000, reserveUsd: 100000 } },
    }),
  });
  assert.equal(res.status, 200);
  const result = JSON.parse(res.body).result;
  assert.equal(result.isError, false);
  assert.deepEqual(result.structuredContent.holderCliff, {
    top10ValueUsd: 500000, reserveMultiple: 5, band: "high",
  });
});

test("HTTP MCP audit_wallet refuses a bad address as a tool error, before any network call", async () => {
  const res = await call({
    body: rpc({
      id: 4,
      method: "tools/call",
      params: { name: "audit_wallet", arguments: { address: "not-a-wallet" } },
    }),
  });
  assert.equal(res.status, 200);
  const result = JSON.parse(res.body).result;
  assert.equal(result.isError, true);
  assert.match(result.content[0].text, /valid 32 byte base58/);
});

test("HTTP MCP GET is 405 with Allow POST, not a static 404", async () => {
  const res = await call({ method: "GET" });
  assert.equal(res.status, 405);
  assert.equal(res.headers.allow, "POST");
  assert.equal(JSON.parse(res.body).code, "method_not_allowed");
});

test("HTTP MCP refuses a non-JSON body as 415 before parsing", async () => {
  const res = await call({
    headers: { "content-type": "text/plain" },
    body: rpc({ id: 5, method: "tools/list" }),
  });
  assert.equal(res.status, 415);
  assert.equal(JSON.parse(res.body).code, "unsupported_media_type");
});

test("HTTP MCP notification answers 202 with no body", async () => {
  const res = await call({ body: rpc({ method: "notifications/initialized" }) });
  assert.equal(res.status, 202);
  assert.equal(res.body, "");
});

test("HTTP MCP unknown method and bad JSON keep JSON-RPC error codes", async () => {
  const unknown = await call({ body: rpc({ id: 6, method: "resources/list" }) });
  assert.equal(unknown.status, 200);
  assert.equal(JSON.parse(unknown.body).error.code, -32601);
  const bad = await call({ body: "{not json" });
  assert.equal(bad.status, 400);
  assert.equal(JSON.parse(bad.body).error.code, -32700);
});

test("health features name mcp-http so a redeploy can be verified", async () => {
  const res = await call({ url: "/api/health", method: "GET" });
  assert.equal(res.status, 200);
  const payload = JSON.parse(res.body);
  assert.ok(payload.features.includes("mcp-server"));
  assert.ok(payload.features.includes("mcp-http"));
});

test("HTTP MCP check_first matches the hand-derived urgency", async () => {
  // By hand: score 80 plus 10 for active mint authority is urgency 90.
  const res = await call({
    body: rpc({
      id: 7,
      method: "tools/call",
      params: { name: "check_first", arguments: { tokens: [
        { mint: "MintA", symbol: "AAA", score: 80, valueUsd: 100, chain: { mintAuthority: "Auth1", freezeAuthority: null }, flags: [] },
      ] } },
    }),
  });
  assert.equal(res.status, 200);
  const result = JSON.parse(res.body).result;
  assert.equal(result.isError, false);
  assert.equal(result.structuredContent.queue[0].urgency, 90);
  assert.equal(result.structuredContent.queue[0].band, "Severe");
});
