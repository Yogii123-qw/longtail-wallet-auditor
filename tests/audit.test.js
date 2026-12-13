import { test } from "node:test";
import assert from "node:assert/strict";
import { auditWallet, diffSnapshots } from "../src/audit.js";

// Test fixtures only: stub clients with fixed data. Nothing here is live
// data and nothing is presented as live data anywhere in the product.

const WALLET = "11111111111111111111111111111111";
const ev = (endpoint) => ({
  source: "test fixture",
  endpoint,
  fetchedAt: "2026-12-04T00:00:00.000Z",
  status: 200,
  cached: false,
  sha256: "0".repeat(64),
});

function stubSolana() {
  return {
    rpcHost: "fixture",
    async getSolBalance() {
      return { lamports: 2_000_000_000, evidence: ev("getBalance") };
    },
    async getTokenAccounts(address, programId) {
      if (programId.startsWith("Tokenkeg")) {
        return {
          accounts: [
            { account: "A1", mint: "MintRisky", programId, rawAmount: "100", decimals: 0, uiAmount: 100, uiAmountString: "100" },
            { account: "A2", mint: "MintCalm", programId, rawAmount: "50", decimals: 0, uiAmount: 50, uiAmountString: "50" },
            { account: "A3", mint: "MintZero", programId, rawAmount: "0", decimals: 0, uiAmount: 0, uiAmountString: "0" },
          ],
          evidence: ev("getTokenAccountsByOwner"),
        };
      }
      return { accounts: [], evidence: ev("getTokenAccountsByOwner") };
    },
    async getMintInfos(mints) {
      const map = new Map();
      for (const mint of mints) {
        map.set(mint, {
          ownerProgram: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
          mintAuthority: mint === "MintRisky" ? "Authority111" : null,
          freezeAuthority: null,
          supply: "1000000",
          decimals: 0,
          isInitialized: true,
          extensions: [],
        });
      }
      return { mints: map, evidence: [ev("getMultipleAccounts")] };
    },
  };
}

function stubCoinGecko(connected = true) {
  return {
    connected,
    async tokenPrices(mints) {
      const token_prices = {};
      const h24_price_change_percentage = {};
      const h24_volume_usd = {};
      for (const mint of mints) {
        token_prices[mint] = mint === "MintRisky" ? "2" : "1";
        h24_price_change_percentage[mint] = mint === "MintRisky" ? "-40" : "1";
        h24_volume_usd[mint] = mint === "MintRisky" ? "500" : "5000000";
      }
      return {
        attributes: { token_prices, h24_price_change_percentage, h24_volume_usd, market_cap_usd: {}, total_reserve_in_usd: {} },
        evidence: ev("/onchain/simple/networks/solana/token_price/..."),
      };
    },
    async tokenInfo(mint) {
      return {
        attributes: {
          name: mint === "MintRisky" ? "Risky Fixture" : "Calm Fixture",
          symbol: mint === "MintRisky" ? "RISK" : "CALM",
          gt_score: mint === "MintRisky" ? 20 : 90,
          gt_score_details: { pool: mint === "MintRisky" ? 10 : 95 },
          gt_verified: false,
          holders: {
            count: mint === "MintRisky" ? 50 : 50000,
            distribution_percentage: { top_10: mint === "MintRisky" ? "75" : "12" },
            last_updated: "2026-12-04T00:00:00Z",
          },
          mint_authority: mint === "MintRisky" ? "yes" : "no",
          freeze_authority: "no",
        },
        evidence: ev(`/onchain/networks/solana/tokens/${mint}/info`),
      };
    },
    async topHolders(mint) {
      return {
        attributes: {
          last_updated_at: "2026-12-04T00:00:00Z",
          holders: [{ rank: 1, address: "Holder111", label: null, percentage: mint === "MintRisky" ? "70" : "5" }],
        },
        evidence: ev(`/onchain/networks/solana/tokens/${mint}/top_holders?holders=10`),
      };
    },
  };
}

test("audit ranks the risky token first and skips zero balances", async () => {
  const result = await auditWallet(WALLET, { solana: stubSolana(), coingecko: stubCoinGecko() });
  assert.equal(result.solBalance, 2);
  assert.equal(result.nonzeroMintCount, 2);
  assert.equal(result.tokens[0].mint, "MintRisky");
  assert.ok(result.tokens[0].score > result.tokens[1].score);
  assert.equal(result.scoredCount, 2);
  assert.match(result.memo, /Data by CoinGecko API/);
  assert.match(result.memo, /not financial advice/);
});

test("audit without CoinGecko key fabricates nothing", async () => {
  const result = await auditWallet(WALLET, { solana: stubSolana(), coingecko: stubCoinGecko(false) });
  assert.equal(result.coingeckoConnected, false);
  for (const token of result.tokens) {
    assert.equal(token.priceUsd, null);
    assert.equal(token.valueUsd, null);
    assert.equal(token.score, null);
    assert.equal(token.name, null);
  }
  assert.match(result.memo, /not connected/);
});

test("invalid address stops before upstream calls", async () => {
  let called = false;
  const solana = stubSolana();
  solana.getSolBalance = async () => {
    called = true;
    return { lamports: 0, evidence: ev("getBalance") };
  };
  await assert.rejects(
    () => auditWallet("0x1234", { solana, coingecko: stubCoinGecko() }),
    (err) => err.code === "invalid_address",
  );
  assert.equal(called, false);
});

test("snapshot diff reports score and authority changes", () => {
  const snapshot = {
    wallet: WALLET,
    finishedAt: "2026-12-03T00:00:00.000Z",
    tokens: [
      { mint: "MintRisky", score: 80, holderCount: 40, priceUsd: 4, chain: { mintAuthority: "Authority111", freezeAuthority: null } },
      { mint: "MintGone", score: 10, holderCount: 5, priceUsd: 1, chain: { mintAuthority: null, freezeAuthority: null } },
    ],
  };
  const current = [
    { mint: "MintRisky", score: 70, holderCount: 50, priceUsd: 2, chain: { mintAuthority: null, freezeAuthority: null } },
    { mint: "MintNew", score: 5, holderCount: 9, priceUsd: 1, chain: { mintAuthority: null, freezeAuthority: null } },
  ];
  const diff = diffSnapshots(snapshot, current);
  const risky = diff.changes.find((c) => c.mint === "MintRisky");
  assert.equal(risky.scoreDelta, -10);
  assert.equal(risky.holderCountDelta, 10);
  assert.equal(risky.mintAuthorityChanged, true);
  assert.equal(risky.priceChangePercent, -50);
  assert.equal(diff.changes.find((c) => c.mint === "MintNew").change, "new_token");
  assert.equal(diff.changes.find((c) => c.mint === "MintGone").change, "no_longer_held");
});

test("inconsistent holder shares read as unknown in the audit, with the reason kept", async () => {
  const coingecko = stubCoinGecko();
  const baseTop = coingecko.topHolders.bind(coingecko);
  coingecko.topHolders = async (mint) => {
    const res = await baseTop(mint);
    if (mint === "MintRisky") {
      res.attributes.holders = [
        { rank: 1, address: "HolderA", label: null, percentage: "70" },
        { rank: 2, address: "HolderB", label: null, percentage: "70" },
      ];
    }
    return res;
  };
  const result = await auditWallet(WALLET, { solana: stubSolana(), coingecko });
  const risky = result.tokens.find((t) => t.mint === "MintRisky");
  assert.equal(risky.top10Percent, null);
  assert.equal(risky.concentration, null);
  assert.match(risky.top10Source, /inconsistent/);
  assert.ok(risky.errors.some((e) => /inconsistent/.test(e)));
});

test("negative USD figures read as unknown, never a negative portfolio, zero stays valid", async () => {
  const coingecko = stubCoinGecko();
  const basePrices = coingecko.tokenPrices.bind(coingecko);
  coingecko.tokenPrices = async (mints) => {
    const res = await basePrices(mints);
    // Hand values: risky price -2 times 100 held would be -200 USD total.
    res.attributes.token_prices.MintRisky = "-2";
    res.attributes.token_prices.MintCalm = "0";
    res.attributes.market_cap_usd = { MintRisky: "-100", MintCalm: "0" };
    res.attributes.total_reserve_in_usd = { MintRisky: "-5", MintCalm: "0" };
    res.attributes.h24_volume_usd.MintRisky = "-9";
    return res;
  };
  const result = await auditWallet(WALLET, { solana: stubSolana(), coingecko });
  const risky = result.tokens.find((t) => t.mint === "MintRisky");
  const calm = result.tokens.find((t) => t.mint === "MintCalm");
  assert.equal(risky.priceUsd, null);
  assert.equal(risky.valueUsd, null);
  assert.equal(risky.marketCapUsd, null);
  assert.equal(risky.reserveUsd, null);
  assert.equal(risky.volume24hUsd, null);
  assert.equal(risky.holderCliff, null);
  assert.ok(risky.errors.some((e) => /Negative USD/.test(e)));
  assert.equal(calm.priceUsd, 0);
  assert.equal(calm.valueUsd, 0);
  assert.equal(result.portfolio.totalValueUsd, 0);
  assert.equal(result.portfolio.highRiskValueUsd, 0);
  assert.ok(!result.csv.includes("-200"));
});

test("out-of-range GT, holders, and 24h change read as unknown, boundaries stay valid", async () => {
  const coingecko = stubCoinGecko();
  const baseInfo = coingecko.tokenInfo.bind(coingecko);
  const basePrices = coingecko.tokenPrices.bind(coingecko);
  coingecko.tokenInfo = async (mint) => {
    const res = await baseInfo(mint);
    if (mint === "MintRisky") {
      res.attributes.gt_score = 101;
      res.attributes.gt_score_details = { pool: 105 };
      res.attributes.holders.count = -5;
    } else {
      res.attributes.gt_score = 100;
      res.attributes.gt_score_details = { pool: 0 };
      res.attributes.holders.count = 0;
    }
    return res;
  };
  coingecko.tokenPrices = async (mints) => {
    const res = await basePrices(mints);
    res.attributes.h24_price_change_percentage.MintRisky = "-101";
    res.attributes.h24_price_change_percentage.MintCalm = "-100";
    return res;
  };
  const result = await auditWallet(WALLET, { solana: stubSolana(), coingecko });
  const risky = result.tokens.find((t) => t.mint === "MintRisky");
  const calm = result.tokens.find((t) => t.mint === "MintCalm");
  assert.equal(risky.gtScore, null);
  assert.equal(risky.gtScoreDetails.pool, null);
  assert.equal(risky.holderCount, null);
  assert.equal(risky.change24hPercent, null);
  assert.equal(risky.components.liquidityQuality, null);
  assert.equal(risky.components.holderCount, null);
  assert.ok(risky.errors.some((e) => /Out-of-range/.test(e)));
  assert.ok(!result.csv.includes("101"));
  assert.ok(!result.csv.includes("-101"));
  assert.equal(calm.gtScore, 100);
  assert.equal(calm.gtScoreDetails.pool, 0);
  assert.equal(calm.holderCount, 0);
  assert.equal(calm.change24hPercent, -100);
});

test("corrupt holder count reads as unknown, safe integers stay valid", async () => {
  // Hand values: 1.5, -1, "100", and 2**53 are not counts of wallets.
  // Each reads as unknown with a null scoring component, never rounded
  // or coerced. Zero and 1000000 are valid counts and stay exact.
  for (const corrupt of [1.5, -1, "100", 2 ** 53]) {
    const coingecko = stubCoinGecko();
    const baseInfo = coingecko.tokenInfo.bind(coingecko);
    coingecko.tokenInfo = async (mint) => {
      const res = await baseInfo(mint);
      res.attributes.holders.count = mint === "MintRisky" ? corrupt : 1000000;
      return res;
    };
    const result = await auditWallet(WALLET, { solana: stubSolana(), coingecko });
    const risky = result.tokens.find((t) => t.mint === "MintRisky");
    const calm = result.tokens.find((t) => t.mint === "MintCalm");
    assert.equal(risky.holderCount, null);
    assert.equal(risky.components.holderCount, null);
    assert.ok(risky.errors.some((e) => /Out-of-range/.test(e)));
    assert.equal(calm.holderCount, 1000000);
    assert.equal(calm.components.holderCount, 0);
  }
  const coingecko = stubCoinGecko();
  const baseInfo = coingecko.tokenInfo.bind(coingecko);
  coingecko.tokenInfo = async (mint) => {
    const res = await baseInfo(mint);
    if (mint === "MintCalm") res.attributes.holders.count = 0;
    return res;
  };
  const result = await auditWallet(WALLET, { solana: stubSolana(), coingecko });
  const calm = result.tokens.find((t) => t.mint === "MintCalm");
  assert.equal(calm.holderCount, 0);
  assert.equal(calm.components.holderCount, 15);
});

test("corrupt individual holder rows read as unknown, boundary rows stay valid", async () => {
  const coingecko = stubCoinGecko();
  const baseTop = coingecko.topHolders.bind(coingecko);
  coingecko.topHolders = async (mint) => {
    const res = await baseTop(mint);
    res.attributes.holders = mint === "MintRisky"
      ? [
          { rank: 0, address: "HolderA", label: null, percentage: "150.5" },
          { rank: 1.5, address: "HolderB", label: null, percentage: "-1" },
        ]
      : [
          { rank: 1, address: "HolderC", label: null, percentage: "100" },
          { rank: 2, address: "HolderD", label: null, percentage: "0" },
        ];
    return res;
  };
  const result = await auditWallet(WALLET, { solana: stubSolana(), coingecko });
  const risky = result.tokens.find((t) => t.mint === "MintRisky");
  const calm = result.tokens.find((t) => t.mint === "MintCalm");
  // Hand values: 150.5 and -1 are outside 0 to 100, rank 0 and 1.5 are not
  // positive integers, so all four read unknown; 100, 0, rank 1, rank 2 valid.
  assert.deepEqual(risky.topHolders.map((h) => [h.rank, h.percentage]), [[null, null], [null, null]]);
  assert.deepEqual(calm.topHolders.map((h) => [h.rank, h.percentage]), [[1, 100], [2, 0]]);
  assert.equal(risky.top10Percent, null);
});

test("corrupt holder timestamps read as unknown, valid fallback normalizes to UTC", async () => {
  const coingecko = stubCoinGecko();
  const baseInfo = coingecko.tokenInfo.bind(coingecko);
  const baseTop = coingecko.topHolders.bind(coingecko);
  coingecko.tokenInfo = async (mint) => {
    const res = await baseInfo(mint);
    res.attributes.holders.last_updated =
      mint === "MintRisky" ? "not-a-date" : "2026-13-40T99:99:99Z";
    return res;
  };
  coingecko.topHolders = async (mint) => {
    const res = await baseTop(mint);
    // Hand value: 07:00 at +07:00 is 00:00 UTC the same day.
    res.attributes.last_updated_at =
      mint === "MintRisky" ? "2026-12-04T07:00:00+07:00" : 12345;
    return res;
  };
  const result = await auditWallet(WALLET, { solana: stubSolana(), coingecko });
  const risky = result.tokens.find((t) => t.mint === "MintRisky");
  const calm = result.tokens.find((t) => t.mint === "MintCalm");
  assert.equal(risky.holdersLastUpdated, "2026-12-04T00:00:00.000Z");
  assert.equal(calm.holdersLastUpdated, null);
  assert.ok(calm.errors.some((e) => /timestamp.*invalid/.test(e)));
  assert.ok(!JSON.stringify(result.tokens).includes("not-a-date"));
});

test("corrupt lamports read as unknown, valid boundary stays exact", async () => {
  // Hand values: 1_500_000_000 lamports is exactly 1.5 SOL; -1, 1.5,
  // "2000000000", and 2**53 (unsafe integer) are corrupt and unknown.
  for (const bad of [-1, 1.5, "2000000000", 2 ** 53]) {
    const solana = stubSolana();
    solana.getSolBalance = async () => ({ lamports: bad, evidence: ev("getBalance") });
    const result = await auditWallet(WALLET, { solana, coingecko: stubCoinGecko() });
    assert.equal(result.solLamports, null);
    assert.equal(result.solBalance, null);
  }
  const solana = stubSolana();
  solana.getSolBalance = async () => ({ lamports: 1_500_000_000, evidence: ev("getBalance") });
  const ok = await auditWallet(WALLET, { solana, coingecko: stubCoinGecko() });
  assert.equal(ok.solLamports, 1_500_000_000);
  assert.equal(ok.solBalance, 1.5);
});
