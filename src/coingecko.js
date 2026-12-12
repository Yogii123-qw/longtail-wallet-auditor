import { evidenceRecord } from "./evidence.js";
import { TtlCache } from "./cache.js";

// CoinGecko onchain endpoints. The key comes from the server environment
// only and is sent as a header. It is never logged and never returned.
// Analyst plan keys use the pro host and the x-cg-pro-api-key header.
// Demo keys can set COINGECKO_API_BASE and COINGECKO_API_KEY_HEADER.
export const DEFAULT_API_BASE = "https://pro-api.coingecko.com/api/v3";
export const DEFAULT_KEY_HEADER = "x-cg-pro-api-key";

export class CoinGeckoError extends Error {
  constructor(message, status) {
    super(message);
    this.name = "CoinGeckoError";
    this.status = status ?? null;
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function createCoinGeckoClient({
  apiKey = "",
  apiBase = DEFAULT_API_BASE,
  keyHeader = DEFAULT_KEY_HEADER,
  fetchImpl = fetch,
  now = () => new Date(),
  cache = new TtlCache(),
  timeoutMs = 20000,
} = {}) {
  const connected = Boolean(apiKey);

  async function get(path, { ttlMs }) {
    if (!connected) {
      throw new CoinGeckoError("CoinGecko API key is not configured on the server", 0);
    }
    const cached = cache.get(path);
    if (cached) {
      return { data: cached.data, evidence: { ...cached.evidence, cached: true } };
    }
    let lastError = null;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const fetchedAt = now().toISOString();
      let response;
      try {
        response = await fetchImpl(`${apiBase}${path}`, {
          headers: { [keyHeader]: apiKey, accept: "application/json" },
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch (err) {
        lastError = new CoinGeckoError(`CoinGecko request failed: ${err.message}`);
        continue;
      }
      const bodyText = await response.text();
      const evidence = evidenceRecord({
        source: "CoinGecko API",
        endpoint: path,
        fetchedAt,
        bodyText,
        status: response.status,
        cached: false,
      });
      if (response.status === 429 && attempt === 0) {
        const retryAfter = Number(response.headers.get("retry-after"));
        const waitMs = Number.isFinite(retryAfter) ? Math.min(retryAfter * 1000, 5000) : 1000;
        lastError = new CoinGeckoError("CoinGecko rate limit (HTTP 429)", 429);
        await sleep(waitMs);
        continue;
      }
      if (!response.ok) {
        throw new CoinGeckoError(`CoinGecko returned HTTP ${response.status}`, response.status);
      }
      let data;
      try {
        data = JSON.parse(bodyText);
      } catch {
        throw new CoinGeckoError("CoinGecko returned invalid JSON");
      }
      cache.set(path, { data, evidence }, ttlMs);
      return { data, evidence };
    }
    throw lastError ?? new CoinGeckoError("CoinGecko request failed");
  }

  return {
    connected,

    async tokenInfo(mint) {
      const path = `/onchain/networks/solana/tokens/${mint}/info`;
      const { data, evidence } = await get(path, { ttlMs: 600_000 });
      return { attributes: data?.data?.attributes ?? null, evidence };
    },

    async topHolders(mint) {
      const path = `/onchain/networks/solana/tokens/${mint}/top_holders?holders=10`;
      const { data, evidence } = await get(path, { ttlMs: 600_000 });
      return { attributes: data?.data?.attributes ?? null, evidence };
    },

    // Prices for many mints in one call. Analyst plan allows 100 addresses.
    async tokenPrices(mints) {
      const path =
        `/onchain/simple/networks/solana/token_price/${mints.join(",")}` +
        "?include_market_cap=true&include_24hr_vol=true&include_24hr_price_change=true&include_total_reserve_in_usd=true";
      const { data, evidence } = await get(path, { ttlMs: 60_000 });
      return { attributes: data?.data?.attributes ?? null, evidence };
    },
  };
}
