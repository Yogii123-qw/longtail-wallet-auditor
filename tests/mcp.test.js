import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { handleMcpLine, handleMcpMessage, MCP_TOOLS } from "../src/mcp.js";

// Each test names the breakage it catches. Expectations are derived by
// hand from the JSON-RPC and MCP shapes, not from the code under test.

test("initialize names the server and protocol, tools/list exposes four read-only tools", async () => {
  // Breakage caught: an MCP client cannot discover any tool.
  const init = await handleMcpMessage({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} });
  assert.equal(init.result.serverInfo.name, "longtail-wallet-auditor");
  assert.equal(init.result.protocolVersion, "2024-11-05");
  const list = await handleMcpMessage({ jsonrpc: "2.0", id: 2, method: "tools/list" });
  assert.deepEqual(
    list.result.tools.map((t) => t.name),
    ["audit_wallet", "explain_scoring", "holder_cliff", "verify_manifest"],
  );
  for (const tool of MCP_TOOLS) {
    assert.equal(tool.inputSchema.additionalProperties, false);
    assert.ok(!JSON.stringify(tool).toLowerCase().includes("api_key"));
  }
});

test("holder_cliff tool computes the hand-derived multiple and stays unknown on missing data", async () => {
  // Breakage caught: guessed multiple, or wrong band at the boundary.
  // By hand: 50 percent of 1,000,000 USD is 500,000 USD, over a
  // 100,000 USD reserve is a 5x multiple, which is the high band edge.
  const ok = await handleMcpMessage({
    jsonrpc: "2.0", id: 3, method: "tools/call",
    params: { name: "holder_cliff", arguments: { top10Percent: 50, marketCapUsd: 1000000, reserveUsd: 100000 } },
  });
  assert.equal(ok.result.isError, false);
  assert.deepEqual(ok.result.structuredContent.holderCliff, {
    top10ValueUsd: 500000, reserveMultiple: 5, band: "high",
  });
  const missing = await handleMcpMessage({
    jsonrpc: "2.0", id: 4, method: "tools/call",
    params: { name: "holder_cliff", arguments: { top10Percent: 50 } },
  });
  assert.equal(missing.result.structuredContent.holderCliff, null);
  assert.equal(missing.result.structuredContent.unknown, true);
});

test("audit_wallet validates the address before any audit call and reports tool errors, not crashes", async () => {
  // Breakage caught: invalid input reaching the network, or a thrown
  // audit killing the stdio server for the next request.
  let calls = 0;
  const audit = async () => { calls += 1; throw Object.assign(new Error("slow"), { code: "timeout" }); };
  const bad = await handleMcpMessage(
    { jsonrpc: "2.0", id: 5, method: "tools/call", params: { name: "audit_wallet", arguments: { address: "not base58!!" } } },
    { audit },
  );
  assert.equal(bad.result.isError, true);
  assert.equal(calls, 0);
  const failed = await handleMcpMessage(
    { jsonrpc: "2.0", id: 6, method: "tools/call", params: { name: "audit_wallet", arguments: { address: "11111111111111111111111111111111" } } },
    { audit },
  );
  assert.equal(failed.result.isError, true);
  assert.match(failed.result.content[0].text, /timeout/);
  assert.equal(calls, 1);
});

test("unknown method, unknown tool, and malformed JSON get JSON-RPC error codes", async () => {
  // Breakage caught: a client hanging on silence instead of an error.
  const method = await handleMcpMessage({ jsonrpc: "2.0", id: 7, method: "resources/list" });
  assert.equal(method.error.code, -32601);
  const tool = await handleMcpMessage({
    jsonrpc: "2.0", id: 8, method: "tools/call", params: { name: "sign_transaction", arguments: {} },
  });
  assert.equal(tool.error.code, -32602);
  const parse = JSON.parse(await handleMcpLine("{not json"));
  assert.equal(parse.error.code, -32700);
  const note = await handleMcpMessage({ jsonrpc: "2.0", method: "notifications/initialized" });
  assert.equal(note, null);
});

test("stdio server answers initialize and tools/list over real pipes", async () => {
  // Breakage caught: protocol bytes polluted by logs, or the entry
  // point never flushing a response line.
  const child = spawn(process.execPath, ["mcp-server.js"], {
    cwd: new URL("..", import.meta.url).pathname,
    env: { ...process.env, COINGECKO_API_KEY: "" },
  });
  let out = "";
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (chunk) => { out += chunk; });
  child.stdin.end(
    `${JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} })}\n` +
    `${JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" })}\n` +
    `${JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list" })}\n`,
  );
  const code = await new Promise((resolve) => child.on("close", resolve));
  assert.equal(code, 0);
  const lines = out.trim().split("\n").map((line) => JSON.parse(line));
  assert.equal(lines.length, 2);
  assert.equal(lines[1].result.tools.length, 4);
});
