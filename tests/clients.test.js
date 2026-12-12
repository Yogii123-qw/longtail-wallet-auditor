import { test } from "node:test";
import assert from "node:assert/strict";
import { TtlCache } from "../src/cache.js";
import { createCoinGeckoClient, CoinGeckoError } from "../src/coingecko.js";
import { createSolanaClient } from "../src/solana.js";
import { sha256Hex } from "../src/evidence.js";

// Test fixtures only: fake fetch implementations, no network, no real key.

function jsonResponse(status, payload, headers = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (name) => headers[name.toLowerCase()] ?? null },
    text: async () => (typeof payload === "string" ? payload : JSON.stringify(payload)),
  };
}

test("cache expires after TTL", () => {
  let nowMs = 1000;
  const cache = new TtlCache(() => nowMs);
  cache.set("k", "v", 5000);
  assert.equal(cache.get("k"), "v");
  nowMs = 5999;
  assert.equal(cache.get("k"), "v");
  nowMs = 6000;
  assert.equal(cache.get("k"), null);
});

test("coingecko client without key reports not connected", async () => {
  const client = createCoinGeckoClient({ apiKey: "" });
  assert.equal(client.connected, false);
  await assert.rejects(() => client.tokenInfo("Mint111"), CoinGeckoError);
});

test("coingecko client sends key header and caches within TTL", async () => {
  let calls = 0;
  let seenHeader = null;
  const fetchImpl = async (url, options) => {
    calls += 1;
    seenHeader = options.headers["x-cg-pro-api-key"];
    return jsonResponse(200, { data: { attributes: { symbol: "TEST" } } });
  };
  const client = createCoinGeckoClient({ apiKey: "test-fixture-key", fetchImpl });
  const first = await client.tokenInfo("Mint111");
  const second = await client.tokenInfo("Mint111");
  assert.equal(calls, 1);
  assert.equal(seenHeader, "test-fixture-key");
  assert.equal(first.attributes.symbol, "TEST");
  assert.equal(first.evidence.cached, false);
  assert.equal(second.evidence.cached, true);
  assert.equal(
    first.evidence.sha256,
    sha256Hex(JSON.stringify({ data: { attributes: { symbol: "TEST" } } })),
  );
  assert.ok(!JSON.stringify(first.evidence).includes("test-fixture-key"));
});

test("coingecko 401 surfaces as an honest error", async () => {
  const client = createCoinGeckoClient({
    apiKey: "test-fixture-key",
    fetchImpl: async () => jsonResponse(401, { error: "unauthorized" }),
  });
  await assert.rejects(
    () => client.topHolders("Mint111"),
    (err) => err instanceof CoinGeckoError && err.status === 401,
  );
});

test("coingecko 429 retries once then succeeds", async () => {
  let calls = 0;
  const client = createCoinGeckoClient({
    apiKey: "test-fixture-key",
    fetchImpl: async () => {
      calls += 1;
      if (calls === 1) return jsonResponse(429, {}, { "retry-after": "0" });
      return jsonResponse(200, { data: { attributes: { holders: [] } } });
    },
  });
  const result = await client.topHolders("Mint111");
  assert.equal(calls, 2);
  assert.deepEqual(result.attributes.holders, []);
});

test("coingecko 5xx surfaces without fabricated data", async () => {
  const client = createCoinGeckoClient({
    apiKey: "test-fixture-key",
    fetchImpl: async () => jsonResponse(503, "upstream down"),
  });
  await assert.rejects(
    () => client.tokenPrices(["Mint111"]),
    (err) => err instanceof CoinGeckoError && err.status === 503,
  );
});

test("solana client parses token accounts and mint info", async () => {
  const fetchImpl = async (url, options) => {
    const body = JSON.parse(options.body);
    if (body.method === "getTokenAccountsByOwner") {
      return jsonResponse(200, {
        result: {
          value: [
            {
              pubkey: "Account111",
              account: {
                data: {
                  parsed: {
                    info: {
                      mint: "Mint111",
                      tokenAmount: { amount: "5000000", decimals: 6, uiAmount: 5, uiAmountString: "5" },
                    },
                  },
                },
              },
            },
          ],
        },
      });
    }
    if (body.method === "getMultipleAccounts") {
      return jsonResponse(200, {
        result: {
          value: [
            {
              owner: "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb",
              data: {
                parsed: {
                  info: {
                    mintAuthority: null,
                    freezeAuthority: "Freeze111",
                    supply: "1000000",
                    decimals: 6,
                    isInitialized: true,
                    extensions: [{ extension: "transferFeeConfig" }],
                  },
                },
              },
            },
          ],
        },
      });
    }
    return jsonResponse(200, { result: { value: 0 } });
  };
  const client = createSolanaClient({ fetchImpl });
  const accounts = await client.getTokenAccounts("Wallet111", "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
  assert.equal(accounts.accounts.length, 1);
  assert.equal(accounts.accounts[0].mint, "Mint111");
  assert.equal(accounts.accounts[0].uiAmount, 5);
  const mints = await client.getMintInfos(["Mint111"]);
  assert.equal(mints.mints.get("Mint111").mintAuthority, null);
  assert.equal(mints.mints.get("Mint111").freezeAuthority, "Freeze111");
  assert.deepEqual(mints.mints.get("Mint111").extensions, ["transferFeeConfig"]);
});
