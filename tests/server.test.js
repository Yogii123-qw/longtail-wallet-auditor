import { test } from "node:test";
import assert from "node:assert/strict";
import { handler } from "../server.js";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";

// Behavior tests for the HTTP boundary a judge actually hits. Each test
// names the breakage it catches: a shared proxy rate bucket, a HEAD 405,
// a sibling-prefix path escape, a 500 for a client body error, or a
// health response that cannot prove which build is live.

function fakeReq({ url = "/", method = "GET", headers = {}, body = null, ip = "203.0.113.1" } = {}) {
  const chunks = body === null ? [] : [Buffer.from(body)];
  // The real client posts application/json. Tests override the header
  // explicitly when they mean to send something else.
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

test("health names the build and features so a redeploy can be verified", async () => {
  const res = await call({ url: "/api/health" });
  assert.equal(res.status, 200);
  const payload = JSON.parse(res.body);
  assert.equal(payload.ok, true);
  assert.equal(payload.service, "longtail-wallet-auditor");
  assert.equal(typeof payload.coingeckoConnected, "boolean");
  assert.ok(payload.features.includes("in-page-verify"));
  assert.ok(payload.features.includes("evidence-manifest"));
  assert.ok(payload.features.includes("holder-cliff"));
  assert.ok(payload.features.includes("usd-validation"));
  assert.ok(payload.features.includes("build-stamp"));
  assert.ok(payload.features.includes("api-error-shape"));
  assert.ok(payload.features.includes("asset-validators"));
  assert.ok("commit" in payload);
});

test("HEAD on health and the home page returns headers without a body", async () => {
  const health = await call({ url: "/api/health", method: "HEAD" });
  assert.equal(health.status, 200);
  assert.equal(health.body, "");
  assert.ok(Number(health.headers["content-length"]) > 0);
  const home = await call({ url: "/", method: "HEAD" });
  assert.equal(home.status, 200);
  assert.equal(home.body, "");
  assert.match(home.headers["content-type"], /text\/html/);
});

test("favicon request serves the project logo instead of a 404", async () => {
  const res = await call({ url: "/favicon.ico" });
  assert.equal(res.status, 200);
  assert.equal(res.headers["content-type"], "image/png");
});

test("encoded traversal to a sibling prefix directory is refused", async () => {
  // The sibling name shares the public prefix, so a bare startsWith
  // check would serve this file. The fixture makes that mutation fail.
  const sibling = new URL("../public2-mutation/", import.meta.url);
  mkdirSync(sibling, { recursive: true });
  writeFileSync(new URL("secret.txt", sibling), "sibling secret");
  try {
    const res = await call({ url: "/%2e%2e%2fpublic2-mutation%2fsecret.txt" });
    assert.equal(res.status, 404);
    assert.doesNotMatch(res.body, /sibling secret/);
  } finally {
    rmSync(sibling, { recursive: true, force: true });
  }
  const up = await call({ url: "/%2e%2e%2fserver.js" });
  assert.equal(up.status, 404);
  assert.doesNotMatch(up.body, /createServer/);
});

test("invalid JSON body is a 400 client error, not a 500", async () => {
  const res = await call({
    url: "/api/audit",
    method: "POST",
    body: "{not json",
    headers: { "x-forwarded-for": "198.51.100.10" },
  });
  assert.equal(res.status, 400);
  assert.match(JSON.parse(res.body).error, /not valid JSON/);
});

test("oversized body is a 413 client error, not a 500", async () => {
  const res = await call({
    url: "/api/audit",
    method: "POST",
    body: JSON.stringify({ address: "x".repeat(300 * 1024) }),
    headers: { "x-forwarded-for": "198.51.100.11" },
  });
  assert.equal(res.status, 413);
});

test("non-object JSON body is a 400 invalid_body, not a 502 leak", async () => {
  // Damage caught: body null used to throw a TypeError that surfaced
  // as 502 upstream_error with the internal message attached.
  for (const [i, body] of ["null", "[]", '"x"', "123", "true"].entries()) {
    const res = await call({
      url: "/api/audit",
      method: "POST",
      body,
      headers: { "x-forwarded-for": `198.51.100.${30 + i}` },
    });
    assert.equal(res.status, 400, body);
    assert.equal(JSON.parse(res.body).code, "invalid_body", body);
    assert.doesNotMatch(res.body, /Cannot read properties/, body);
  }
});

test("malformed snapshot is a 400 invalid_snapshot, not a silent empty diff", async () => {
  // Damage caught: a string snapshot used to be accepted and diffed
  // against no tokens, so the drift panel read as measured change.
  const badSnapshots = ["x", [], { tokens: "x" }, { tokens: [null] }, { tokens: [{ score: 1 }] }];
  for (const [i, snapshot] of badSnapshots.entries()) {
    const res = await call({
      url: "/api/audit",
      method: "POST",
      body: JSON.stringify({ address: "not-a-wallet", snapshot }),
      headers: { "x-forwarded-for": `198.51.100.${40 + i}` },
    });
    assert.equal(res.status, 400, JSON.stringify(snapshot));
    assert.equal(JSON.parse(res.body).code, "invalid_snapshot", JSON.stringify(snapshot));
  }
  const okShape = await call({
    url: "/api/audit",
    method: "POST",
    body: JSON.stringify({ address: "not-a-wallet", snapshot: { tokens: [{ mint: "abc" }] } }),
    headers: { "x-forwarded-for": "198.51.100.50" },
  });
  assert.equal(JSON.parse(okShape.body).code, "invalid_address");
});

test("rate limit keys on the forwarded visitor, not the shared proxy socket", async () => {
  const sharedSocket = "10.0.0.9";
  let last = null;
  for (let i = 0; i < 31; i += 1) {
    last = await call({
      url: "/api/audit",
      method: "POST",
      body: JSON.stringify({ address: "not-a-wallet" }),
      headers: { "x-forwarded-for": "198.51.100.20, 10.0.0.9" },
      ip: sharedSocket,
    });
  }
  assert.equal(last.status, 429);
  const retryAfter = Number(last.headers["retry-after"]);
  assert.ok(Number.isInteger(retryAfter) && retryAfter >= 1 && retryAfter <= 3600, "Retry-After names seconds left in the window");
  const otherVisitor = await call({
    url: "/api/audit",
    method: "POST",
    body: JSON.stringify({ address: "not-a-wallet" }),
    headers: { "x-forwarded-for": "198.51.100.21" },
    ip: sharedSocket,
  });
  assert.equal(otherVisitor.status, 400);
});

test("security headers ride on every response", async () => {
  const res = await call({ url: "/" });
  assert.equal(res.status, 200);
  assert.equal(res.headers["x-content-type-options"], "nosniff");
  assert.match(res.headers["content-security-policy"], /frame-ancestors 'none'/);
  assert.match(res.headers["content-security-policy"], /object-src 'none'/);
});

test("judge-facing static assets serve with their content types", async () => {
  // Damage caught: a redeploy that drops a bundled public asset leaves
  // the logo, share image, manifest, or a page script at 404 while the
  // health check still reads ok, so each asset is checked by name.
  const assets = [
    ["/logo.png", "image/png"],
    ["/logo-mark.png", "image/png"],
    ["/og.png", "image/png"],
    ["/site.webmanifest", "application/manifest+json"],
    ["/styles.css", "text/css; charset=utf-8"],
    ["/filter.js", "text/javascript; charset=utf-8"],
    ["/errors.js", "text/javascript; charset=utf-8"],
    ["/freshness.js", "text/javascript; charset=utf-8"],
    ["/buildstamp.js", "text/javascript; charset=utf-8"],
    ["/verify.js", "text/javascript; charset=utf-8"],
    ["/app.js", "text/javascript; charset=utf-8"],
  ];
  for (const [url, contentType] of assets) {
    const res = await call({ url });
    assert.equal(res.status, 200, url);
    assert.equal(res.headers["content-type"], contentType, url);
    assert.ok(Number(res.headers["content-length"]) > 0, url);
  }
});

test("static cache policy is honest for unhashed assets", async () => {
  // Damage caught: logo-mark served no-cache while logo cached, or
  // unhashed code cached stale after a redeploy a judge then runs.
  for (const url of ["/logo.png", "/logo-mark.png", "/og.png"]) {
    const res = await call({ url });
    assert.equal(res.headers["cache-control"], "public, max-age=3600, must-revalidate", url);
  }
  for (const url of ["/", "/app.js", "/styles.css", "/site.webmanifest"]) {
    const res = await call({ url });
    assert.equal(res.headers["cache-control"], "no-cache, must-revalidate", url);
  }
  const health = await call({ url: "/api/health" });
  assert.equal(health.headers["cache-control"], "no-store");
});

test("wrong method on a known route is 405 with Allow, not a static 404", async () => {
  // Damage caught: GET or HEAD on /api/audit used to fall through to
  // the static file handler and read as a missing route, and every
  // 405 omitted the Allow header a client needs to correct itself.
  const auditGet = await call({ url: "/api/audit" });
  assert.equal(auditGet.status, 405);
  assert.equal(auditGet.headers.allow, "POST");
  assert.equal(JSON.parse(auditGet.body).code, "method_not_allowed");
  const auditHead = await call({ url: "/api/audit", method: "HEAD" });
  assert.equal(auditHead.status, 405);
  assert.equal(auditHead.headers.allow, "POST");
  assert.equal(auditHead.body, "");
  const healthPost = await call({ url: "/api/health", method: "POST", body: "{}" });
  assert.equal(healthPost.status, 405);
  assert.equal(healthPost.headers.allow, "GET, HEAD");
  const rootPut = await call({ url: "/", method: "PUT", body: "{}" });
  assert.equal(rootPut.status, 405);
  assert.equal(rootPut.headers.allow, "GET, HEAD");
});

test("audit refuses a non-JSON media type with 415 before parsing", async () => {
  // Damage caught: a text/plain simple request carrying JSON used to
  // reach the parser and the rate bucket as if it were the real
  // client, so junk traffic could burn a visitor quota.
  const plain = await call({
    url: "/api/audit",
    method: "POST",
    body: JSON.stringify({ address: "not-a-wallet" }),
    headers: { "content-type": "text/plain", "x-forwarded-for": "198.51.100.60" },
  });
  assert.equal(plain.status, 415);
  assert.equal(JSON.parse(plain.body).code, "unsupported_media_type");
  const missing = await call({
    url: "/api/audit",
    method: "POST",
    body: JSON.stringify({ address: "not-a-wallet" }),
    headers: { "content-type": "", "x-forwarded-for": "198.51.100.61" },
  });
  assert.equal(missing.status, 415);
  const charset = await call({
    url: "/api/audit",
    method: "POST",
    body: JSON.stringify({ address: "not-a-wallet" }),
    headers: { "content-type": "Application/JSON; charset=utf-8", "x-forwarded-for": "198.51.100.62" },
  });
  assert.equal(charset.status, 400);
  assert.equal(JSON.parse(charset.body).code, "invalid_address");
});

test("unknown API route is a JSON 404 with a code, for any method", async () => {
  // Damage caught: /api/does-not-exist and a trailing slash on
  // /api/health/ fell through to the static handler and returned a
  // 404 without the code field every other API error carries, and a
  // POST to an unknown API route read as 405 for a static file.
  for (const options of [
    { url: "/api/does-not-exist" },
    { url: "/api/health/" },
    { url: "/api/audit/" },
    { url: "/api" },
    { url: "/api/does-not-exist", method: "POST", body: "{}" },
  ]) {
    const res = await call(options);
    assert.equal(res.status, 404, JSON.stringify(options));
    assert.match(res.headers["content-type"], /application\/json/);
    assert.equal(JSON.parse(res.body).code, "not_found", JSON.stringify(options));
    assert.equal(JSON.parse(res.body).ok, false);
  }
  const head = await call({ url: "/api/does-not-exist", method: "HEAD" });
  assert.equal(head.status, 404);
  assert.equal(head.body, "");
  const missingFile = await call({ url: "/no-such-page.html" });
  assert.equal(missingFile.status, 404);
  assert.equal(JSON.parse(missingFile.body).code, "not_found");
});

test("static assets carry a strong ETag and answer 304 on revalidation", async () => {
  // Damage caught: must-revalidate without a validator forced a full
  // body download on every revalidation, so the cache policy cost
  // bandwidth and proved nothing about which bytes a judge held.
  const first = await call({ url: "/logo.png" });
  assert.equal(first.status, 200);
  assert.match(first.headers.etag, /^"[0-9a-f]{64}"$/);
  const again = await call({ url: "/logo.png", headers: { "if-none-match": first.headers.etag } });
  assert.equal(again.status, 304);
  assert.equal(again.body, "");
  assert.equal(again.headers.etag, first.headers.etag);
  assert.equal(again.headers["cache-control"], "public, max-age=3600, must-revalidate");
  const weak = await call({ url: "/app.js", headers: { "if-none-match": 'W/"deadbeef", "also-stale"' } });
  assert.equal(weak.status, 200);
  assert.match(weak.headers.etag, /^"[0-9a-f]{64}"$/);
  const weakMatch = await call({ url: "/app.js", headers: { "if-none-match": "W/" + weak.headers.etag } });
  assert.equal(weakMatch.status, 304);
  const head = await call({ url: "/logo.png", method: "HEAD", headers: { "if-none-match": first.headers.etag } });
  assert.equal(head.status, 304);
  assert.equal(head.body, "");
});
