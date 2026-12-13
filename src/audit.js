import { isValidSolanaAddress } from "./base58.js";
import { SPL_TOKEN_PROGRAM, TOKEN_2022_PROGRAM, validLamports } from "./solana.js";
import { scoreToken } from "./scoring.js";
import { buildMemo } from "./memo.js";
import { buildCsv } from "./csv.js";
import { buildReceipt } from "./receipt.js";
import { buildEvidenceManifest } from "./manifest.js";
import { concentrationProfile, validatedHolderShares } from "./concentration.js";
import { changeAlerts, sortAlerts } from "./alerts.js";
import { portfolioSummary, priorityQueue } from "./portfolio.js";
import { authorityDrift } from "./drift.js";
import { exitStress, holderCliff } from "./exit.js";
import { groundedness } from "./grounded.js";
import { scoreDrivers } from "./drivers.js";

export const MAX_AUDIT_TOKENS = 25;

const num = (x) => {
  if (x === null || x === undefined || x === "") return null;
  const n = Number(x);
  return Number.isFinite(n) ? n : null;
};

// USD figures cannot be negative. A negative price, market cap, reserve, or
// volume from upstream is corrupt data, not a negative portfolio: it becomes
// unknown (null) and is named in the token errors, never clamped to zero,
// because clamping would invent a worthless token. Zero stays valid.
const usdNum = (x) => {
  const n = num(x);
  return n !== null && n >= 0 ? n : null;
};
const isNegativeUsd = (x) => {
  const n = num(x);
  return n !== null && n < 0;
};

// Range validation at the audit boundary, so corrupt upstream figures read
// as unknown everywhere (UI, CSV, memo, diff), not only inside scoring.
// GT score is a 0 to 100 scale, holder count cannot be negative, and a
// price cannot fall more than 100 percent in 24 hours. Boundary values
// stay valid: GT 0 and 100, holders 0, change -100.
const rangeNum = (x, min, max) => {
  const n = num(x);
  return n !== null && n >= min && n <= max ? n : null;
};
const outOfRange = (x, min, max) => {
  const n = num(x);
  return n !== null && (n < min || n > max);
};

// A holder count is a count of wallets: only a safe integer number at or
// above zero is evidence. A fraction, a string, a negative, or an unsafe
// integer is corrupt upstream data and reads as unknown (null), never
// rounded, coerced, or clamped into an invented holder base. Zero and
// large safe integers stay valid.
const validHolderCount = (x) =>
  typeof x === "number" && Number.isSafeInteger(x) && x >= 0 ? x : null;

// Holder freshness timestamps must be ISO datetimes with an explicit zone.
// Anything else (free text, a bare number, a zone-less local time, an
// impossible calendar date) reads as unknown instead of passing through
// raw, and a corrupt first source falls back to the second source instead
// of masking it. Valid values normalize to UTC ISO form.
const isoTimestamp = (x) => {
  if (typeof x !== "string") return null;
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/.test(x)) return null;
  const ms = Date.parse(x);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
};

async function mapPool(items, limit, worker) {
  const results = new Array(items.length);
  let next = 0;
  async function run() {
    while (next < items.length) {
      const index = next;
      next += 1;
      results[index] = await worker(items[index], index);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, run));
  return results;
}

function authorityFlag(value) {
  // CoinGecko reports "yes" or "no" for authority status, or null.
  if (value === "yes") return true;
  if (value === "no") return false;
  return null;
}

export async function auditWallet(address, { solana, coingecko, now = () => new Date(), snapshot = null }) {
  const startedAt = now().toISOString();
  const steps = [];
  if (!isValidSolanaAddress(address ?? "")) {
    const err = new Error("Invalid Solana address. Paste a base58 public key of 32 bytes.");
    err.code = "invalid_address";
    throw err;
  }
  const wallet = address.trim();

  const balance = await solana.getSolBalance(wallet);
  steps.push({ step: "Read SOL balance from Solana RPC", at: now().toISOString() });

  const [spl, token2022] = await Promise.all([
    solana.getTokenAccounts(wallet, SPL_TOKEN_PROGRAM),
    solana.getTokenAccounts(wallet, TOKEN_2022_PROGRAM),
  ]);
  steps.push({
    step: `Read token accounts from Solana RPC (${spl.accounts.length} SPL Token, ${token2022.accounts.length} Token-2022)`,
    at: now().toISOString(),
  });

  const nonzero = [...spl.accounts, ...token2022.accounts].filter((a) => a.rawAmount !== "0");
  // One row per mint. A wallet can hold several accounts for the same mint,
  // so balances are summed in UI units for display and ordering.
  const byMint = new Map();
  for (const account of nonzero) {
    const existing = byMint.get(account.mint);
    if (existing) {
      existing.accountCount += 1;
      existing.uiAmount = (existing.uiAmount ?? 0) + (account.uiAmount ?? 0);
    } else {
      byMint.set(account.mint, { ...account, accountCount: 1 });
    }
  }
  const holdings = [...byMint.values()];

  // Price lookup first when CoinGecko is connected, so the 25 token audit cap
  // keeps the most valuable holdings. Without a key, ordering falls back to
  // raw UI amount and the result says so.
  let priceAttributes = null;
  let priceEvidence = null;
  let priceError = null;
  if (coingecko.connected && holdings.length > 0) {
    try {
      const priced = await coingecko.tokenPrices(holdings.slice(0, 100).map((h) => h.mint));
      priceAttributes = priced.attributes;
      priceEvidence = priced.evidence;
      steps.push({ step: "Fetched CoinGecko token prices", at: now().toISOString() });
    } catch (err) {
      priceError = err.message;
      steps.push({ step: `CoinGecko token prices unavailable: ${err.message}`, at: now().toISOString() });
    }
  }

  const priceOf = (mint) => usdNum(priceAttributes?.token_prices?.[mint]);
  for (const holding of holdings) {
    holding.priceUsd = priceOf(holding.mint);
    holding.negativeUsd = isNegativeUsd(priceAttributes?.token_prices?.[holding.mint]);
    holding.valueUsd =
      holding.priceUsd !== null && holding.uiAmount !== null && holding.uiAmount >= 0
        ? holding.priceUsd * holding.uiAmount
        : null;
  }
  const orderingBasis = priceAttributes ? "usd_value" : "ui_amount";
  holdings.sort((a, b) => {
    const av = orderingBasis === "usd_value" ? a.valueUsd ?? -1 : a.uiAmount ?? 0;
    const bv = orderingBasis === "usd_value" ? b.valueUsd ?? -1 : b.uiAmount ?? 0;
    return bv - av;
  });
  const audited = holdings.slice(0, MAX_AUDIT_TOKENS);
  const skippedCount = holdings.length - audited.length;

  let mintInfos = new Map();
  let mintEvidence = [];
  let mintError = null;
  if (audited.length > 0) {
    try {
      const fetched = await solana.getMintInfos(audited.map((h) => h.mint));
      mintInfos = fetched.mints;
      mintEvidence = fetched.evidence;
      steps.push({ step: "Checked mint and freeze authority on Solana RPC", at: now().toISOString() });
    } catch (err) {
      mintError = err.message;
      steps.push({ step: `Mint authority check unavailable: ${err.message}`, at: now().toISOString() });
    }
  }

  const tokens = await mapPool(audited, 5, async (holding) => {
    const evidence = [];
    if (priceEvidence) evidence.push(priceEvidence);
    evidence.push(...mintEvidence);
    const errors = [];
    let info = null;
    let holders = null;
    if (coingecko.connected) {
      try {
        const res = await coingecko.tokenInfo(holding.mint);
        info = res.attributes;
        evidence.push(res.evidence);
      } catch (err) {
        errors.push(`Token info: ${err.message}`);
      }
      try {
        const res = await coingecko.topHolders(holding.mint);
        holders = res.attributes;
        evidence.push(res.evidence);
      } catch (err) {
        errors.push(`Top holders: ${err.message}`);
      }
    }
    if (priceError) errors.push(`Token prices: ${priceError}`);
    if (mintError) errors.push(`Mint authority check: ${mintError}`);

    const chain = mintInfos.get(holding.mint) ?? null;
    const chainMintActive = chain ? chain.mintAuthority !== null : null;
    const chainFreezeActive = chain ? chain.freezeAuthority !== null : null;
    const cgMintActive = authorityFlag(info?.mint_authority);
    const cgFreezeActive = authorityFlag(info?.freeze_authority);
    const flags = [];
    if (chainMintActive !== null && cgMintActive !== null && chainMintActive !== cgMintActive) {
      flags.push("Mint authority differs between Solana RPC and CoinGecko");
    }
    if (chainFreezeActive !== null && cgFreezeActive !== null && chainFreezeActive !== cgFreezeActive) {
      flags.push("Freeze authority differs between Solana RPC and CoinGecko");
    }
    if (chain?.extensions?.length) {
      flags.push(`Token-2022 extensions present: ${chain.extensions.join(", ")}`);
    }

    let top10Percent = num(info?.holders?.distribution_percentage?.top_10);
    if (top10Percent !== null && (top10Percent < 0 || top10Percent > 100.5)) top10Percent = null;
    let top10Source = top10Percent !== null ? "CoinGecko holder distribution" : null;
    if (Array.isArray(holders?.holders) && holders.holders.length > 0) {
      const shares = validatedHolderShares(holders.holders);
      if (shares) {
        const sum = shares.reduce((acc, pct) => acc + pct, 0);
        top10Percent = Math.round(sum * 10000) / 10000;
        top10Source = "CoinGecko top holders sum";
      } else {
        // Impossible or corrupt shares prove nothing. Unknown, never a
        // clamped or filtered figure, and the reason stays visible.
        top10Percent = null;
        top10Source = "CoinGecko top holders inconsistent, treated as unknown";
        errors.push("Top holder shares were inconsistent and treated as unknown");
      }
    }

    const marketCapUsd = usdNum(priceAttributes?.market_cap_usd?.[holding.mint]);
    const reserveUsd = usdNum(priceAttributes?.total_reserve_in_usd?.[holding.mint]);
    const volume24hUsd = usdNum(priceAttributes?.h24_volume_usd?.[holding.mint]);
    if (
      holding.negativeUsd ||
      isNegativeUsd(priceAttributes?.market_cap_usd?.[holding.mint]) ||
      isNegativeUsd(priceAttributes?.total_reserve_in_usd?.[holding.mint]) ||
      isNegativeUsd(priceAttributes?.h24_volume_usd?.[holding.mint])
    ) {
      errors.push("Negative USD figures from CoinGecko were treated as unknown");
    }

    const gtScore = rangeNum(info?.gt_score, 0, 100);
    const poolScore = rangeNum(info?.gt_score_details?.pool, 0, 100);
    const holderCount = validHolderCount(info?.holders?.count);
    const change24hPercent = rangeNum(
      priceAttributes?.h24_price_change_percentage?.[holding.mint], -100, Infinity);
    if (
      outOfRange(info?.gt_score, 0, 100) ||
      outOfRange(info?.gt_score_details?.pool, 0, 100) ||
      (info?.holders?.count != null && holderCount === null) ||
      outOfRange(priceAttributes?.h24_price_change_percentage?.[holding.mint], -100, Infinity)
    ) {
      errors.push("Out-of-range figures from CoinGecko were treated as unknown");
    }
    const gtScoreDetails = info?.gt_score_details
      ? { ...info.gt_score_details, pool: poolScore }
      : null;
    const holdersLastUpdated =
      isoTimestamp(info?.holders?.last_updated) ?? isoTimestamp(holders?.last_updated_at);
    if (
      holdersLastUpdated === null &&
      (info?.holders?.last_updated != null || holders?.last_updated_at != null)
    ) {
      errors.push("Holder update timestamp from CoinGecko was invalid and treated as unknown");
    }

    const scored = scoreToken({
      top10Percent,
      poolScore,
      gtScore,
      mintAuthorityActive: chainMintActive ?? cgMintActive,
      freezeAuthorityActive: chainFreezeActive ?? cgFreezeActive,
      holderCount,
      change24hPercent,
      volume24hUsd,
    });

    return {
      mint: holding.mint,
      name: info?.name ?? null,
      symbol: info?.symbol ?? null,
      metadataSource: info ? "CoinGecko token info" : null,
      gtVerified: info?.gt_verified ?? null,
      accountCount: holding.accountCount,
      uiAmount: holding.uiAmount,
      decimals: holding.decimals,
      priceUsd: holding.priceUsd,
      valueUsd: holding.valueUsd,
      marketCapUsd,
      reserveUsd,
      change24hPercent,
      volume24hUsd,
      gtScore,
      gtScoreDetails,
      holderCount,
      holdersLastUpdated,
      top10Percent,
      top10Source,
      concentration: concentrationProfile(holders?.holders),
      holderCliff: holderCliff({
        top10Percent,
        marketCapUsd,
        reserveUsd,
      }),
      // Individual holder rows fail closed too: a share outside 0 to 100
      // or a rank that is not a positive integer reads as unknown (null),
      // never clamped, so the API cannot show a 150 percent holder while
      // the aggregate above already refuses the same rows.
      topHolders: Array.isArray(holders?.holders)
        ? holders.holders.map((h) => {
            const rank = num(h.rank);
            return {
              rank: rank !== null && Number.isInteger(rank) && rank >= 1 ? rank : null,
              address: h.address ?? null,
              label: h.label ?? null,
              percentage: rangeNum(h.percentage, 0, 100),
            };
          })
        : null,
      chain: chain
        ? {
            ownerProgram: chain.ownerProgram,
            mintAuthority: chain.mintAuthority,
            freezeAuthority: chain.freezeAuthority,
            supply: chain.supply,
            decimals: chain.decimals,
            extensions: chain.extensions,
          }
        : null,
      coingeckoAuthority: { mint: info?.mint_authority ?? null, freeze: info?.freeze_authority ?? null },
      flags,
      errors,
      score: scored.score,
      band: scored.band,
      scoreReason: scored.reason,
      components: scored.components,
      drivers: scoreDrivers(scored.components),
      coveragePercent: scored.coveragePercent,
      evidence,
    };
  });

  tokens.sort((a, b) => {
    if (a.score === null && b.score === null) return (b.valueUsd ?? 0) - (a.valueUsd ?? 0);
    if (a.score === null) return 1;
    if (b.score === null) return -1;
    return b.score - a.score;
  });
  steps.push({ step: "Scored and ranked tokens deterministically", at: now().toISOString() });

  const result = {
    wallet,
    startedAt,
    finishedAt: now().toISOString(),
    coingeckoConnected: coingecko.connected,
    solLamports: validLamports(balance.lamports),
    solBalance: validLamports(balance.lamports) !== null ? validLamports(balance.lamports) / 1e9 : null,
    tokenAccountCount: spl.accounts.length + token2022.accounts.length,
    nonzeroMintCount: holdings.length,
    auditedCount: tokens.length,
    skippedCount,
    orderingBasis,
    scoredCount: tokens.filter((t) => t.score !== null).length,
    steps,
    walletEvidence: [balance.evidence, spl.evidence, token2022.evidence],
    tokens,
    portfolio: portfolioSummary(tokens),
    priorityQueue: priorityQueue(tokens),
    diff: snapshot ? diffSnapshots(snapshot, tokens) : null,
    drift: snapshot ? authorityDrift(snapshot.tokens, tokens) : null,
    exit: exitStress(tokens),
    grounded: groundedness(tokens, { referenceTimeMs: now().getTime() }),
  };
  const allEvidence = [...result.walletEvidence];
  for (const token of tokens) allEvidence.push(...token.evidence);
  result.evidenceManifest = buildEvidenceManifest({
    wallet,
    finishedAt: result.finishedAt,
    evidence: allEvidence,
  });
  result.memo = buildMemo(result);
  result.csv = buildCsv(result);
  result.receipt = buildReceipt(result);
  return result;
}

export function diffSnapshots(snapshot, currentTokens) {
  const previous = new Map((snapshot?.tokens ?? []).map((t) => [t.mint, t]));
  const changes = [];
  for (const token of currentTokens) {
    const before = previous.get(token.mint);
    if (!before) {
      changes.push({ mint: token.mint, change: "new_token" });
      continue;
    }
    const entry = { mint: token.mint, change: "compared" };
    if (before.score !== null && token.score !== null) {
      entry.scoreDelta = Math.round((token.score - before.score) * 10) / 10;
    }
    if (before.holderCount !== null && token.holderCount !== null) {
      entry.holderCountDelta = token.holderCount - before.holderCount;
    }
    const beforeMint = before.chain?.mintAuthority ?? null;
    const nowMint = token.chain?.mintAuthority ?? null;
    if (beforeMint !== nowMint) entry.mintAuthorityChanged = true;
    const beforeFreeze = before.chain?.freezeAuthority ?? null;
    const nowFreeze = token.chain?.freezeAuthority ?? null;
    if (beforeFreeze !== nowFreeze) entry.freezeAuthorityChanged = true;
    if (before.top10Percent !== null && before.top10Percent !== undefined && token.top10Percent !== null && token.top10Percent !== undefined) {
      entry.top10Delta = Math.round((token.top10Percent - before.top10Percent) * 100) / 100;
    }
    if (before.priceUsd && token.priceUsd) {
      entry.priceChangePercent = Math.round(((token.priceUsd - before.priceUsd) / before.priceUsd) * 10000) / 100;
    }
    changes.push(entry);
  }
  const alerts = sortAlerts(currentTokens.flatMap((token) => changeAlerts(previous.get(token.mint), token)));
  const currentMints = new Set(currentTokens.map((t) => t.mint));
  for (const mint of previous.keys()) {
    if (!currentMints.has(mint)) changes.push({ mint, change: "no_longer_held" });
  }
  return { snapshotWallet: snapshot?.wallet ?? null, snapshotFinishedAt: snapshot?.finishedAt ?? null, changes, alerts };
}
