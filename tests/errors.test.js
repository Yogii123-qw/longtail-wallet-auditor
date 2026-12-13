import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

// Load the exact browser file, the same way tests/filter.test.js does.
const source = readFileSync(new URL("../public/errors.js", import.meta.url), "utf8");
const sandbox = {};
vm.runInNewContext(source, sandbox);
const { classifyAuditFailure } = sandbox.AuditErrors;

// Expected kinds and addressInvalid flags below are derived by hand from
// the failure contract: only a bad address may mark the field invalid;
// rate limits, timeouts, network loss, hosting error pages, and upstream
// failures must say so plainly and never blame the address.

test("invalid address is the only failure that marks the field invalid", () => {
  const byCode = classifyAuditFailure({ status: 400, code: "invalid_address", serverError: "Invalid Solana address" });
  assert.equal(byCode.kind, "invalid-address");
  assert.equal(byCode.addressInvalid, true);
  const byMessage = classifyAuditFailure({ status: 400, serverError: "Address must be base58" });
  assert.equal(byMessage.kind, "invalid-address");
  assert.equal(byMessage.addressInvalid, true);
});

test("rate limit does not blame the address and says to wait", () => {
  const verdict = classifyAuditFailure({ status: 429, code: "rate_limited", serverError: "Too many audits" });
  assert.equal(verdict.kind, "rate-limited");
  assert.equal(verdict.addressInvalid, false);
  assert.match(verdict.message, /Wait a few minutes/);
  assert.doesNotMatch(verdict.message, /not a valid/);
});

test("client timeout and abort are timeouts, not address errors", () => {
  for (const name of ["TimeoutError", "AbortError"]) {
    const verdict = classifyAuditFailure({ name });
    assert.equal(verdict.kind, "timeout");
    assert.equal(verdict.addressInvalid, false);
    assert.match(verdict.message, /no result was produced/);
  }
});

test("network failure is named as a connection problem", () => {
  const verdict = classifyAuditFailure({ networkError: true, name: "TypeError" });
  assert.equal(verdict.kind, "network");
  assert.equal(verdict.addressInvalid, false);
});

test("hosting error page (non-JSON 504) is a server failure with its status", () => {
  const verdict = classifyAuditFailure({ status: 504, nonJsonResponse: true });
  assert.equal(verdict.kind, "server-unavailable");
  assert.equal(verdict.addressInvalid, false);
  assert.match(verdict.message, /HTTP 504/);
  assert.match(verdict.message, /not an address problem/);
});

test("upstream 502 keeps the server detail and refuses a partial result", () => {
  const verdict = classifyAuditFailure({ status: 502, code: "upstream_error", serverError: "CoinGecko rate limit (HTTP 429)" });
  assert.equal(verdict.kind, "upstream");
  assert.equal(verdict.addressInvalid, false);
  assert.match(verdict.message, /CoinGecko rate limit/);
  assert.match(verdict.message, /rather than a partial one/);
});

test("unknown failures still produce an honest message, never empty", () => {
  for (const input of [{}, null, undefined, { status: 418 }, { serverError: "Odd" }]) {
    const verdict = classifyAuditFailure(input);
    assert.equal(verdict.kind, "unknown");
    assert.equal(verdict.addressInvalid, false);
    assert.ok(verdict.message.length > 20);
  }
});

test("no failure message tells the judge to check a valid address", () => {
  const inputs = [
    { status: 429 },
    { name: "TimeoutError" },
    { networkError: true },
    { status: 503, nonJsonResponse: true },
    { status: 502, serverError: "RPC down" },
    {},
  ];
  for (const input of inputs) {
    assert.doesNotMatch(classifyAuditFailure(input).message, /check the address/i);
  }
});
