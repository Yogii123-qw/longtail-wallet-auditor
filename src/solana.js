import { evidenceRecord } from "./evidence.js";

export const SPL_TOKEN_PROGRAM = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
export const TOKEN_2022_PROGRAM = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";
export const DEFAULT_RPC_URL = "https://api.mainnet-beta.solana.com";

// Lamports are the atomic SOL unit: a non-negative safe integer only.
// A negative, fractional, string, or unsafe-integer value from RPC is
// corrupt data and reads as unknown (null), never as a negative balance.
export function validLamports(x) {
  return typeof x === "number" && Number.isSafeInteger(x) && x >= 0 ? x : null;
}

export class RpcError extends Error {
  constructor(message, status) {
    super(message);
    this.name = "RpcError";
    this.status = status ?? null;
  }
}

export function createSolanaClient({
  rpcUrl = DEFAULT_RPC_URL,
  fetchImpl = fetch,
  now = () => new Date(),
  timeoutMs = 20000,
} = {}) {
  let rpcHost = "solana-rpc";
  try {
    rpcHost = new URL(rpcUrl).host;
  } catch {
    rpcHost = "invalid-rpc-url";
  }

  async function call(method, params) {
    const fetchedAt = now().toISOString();
    let response;
    try {
      response = await fetchImpl(rpcUrl, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (err) {
      throw new RpcError(`Solana RPC ${method} request failed: ${err.message}`);
    }
    const bodyText = await response.text();
    const evidence = evidenceRecord({
      source: `Solana RPC (${rpcHost})`,
      endpoint: method,
      fetchedAt,
      bodyText,
      status: response.status,
      cached: false,
    });
    if (!response.ok) {
      throw new RpcError(`Solana RPC ${method} returned HTTP ${response.status}`, response.status);
    }
    let parsed;
    try {
      parsed = JSON.parse(bodyText);
    } catch {
      throw new RpcError(`Solana RPC ${method} returned invalid JSON`);
    }
    if (parsed.id !== undefined && parsed.id !== 1) {
      throw new RpcError(`Solana RPC ${method} response id mismatch`);
    }
    if (parsed.error) {
      throw new RpcError(
        `Solana RPC ${method} error ${parsed.error.code ?? ""}: ${parsed.error.message ?? "unknown"}`.trim(),
      );
    }
    return { result: parsed.result, evidence };
  }

  return {
    rpcHost,

    async getSolBalance(address) {
      const { result, evidence } = await call("getBalance", [address]);
      return { lamports: validLamports(result?.value), evidence };
    },

    // Token accounts for one program, parsed by the RPC node itself so both
    // SPL Token and Token-2022 layouts are handled by the chain software.
    async getTokenAccounts(address, programId) {
      const { result, evidence } = await call("getTokenAccountsByOwner", [
        address,
        { programId },
        { encoding: "jsonParsed" },
      ]);
      const accounts = [];
      for (const entry of result?.value ?? []) {
        const info = entry?.account?.data?.parsed?.info;
        if (!info?.mint || !info?.tokenAmount) continue;
        accounts.push({
          account: entry.pubkey,
          mint: info.mint,
          programId,
          rawAmount: String(info.tokenAmount.amount ?? "0"),
          decimals: info.tokenAmount.decimals ?? null,
          uiAmount: info.tokenAmount.uiAmount ?? null,
          uiAmountString: info.tokenAmount.uiAmountString ?? null,
        });
      }
      return { accounts, evidence };
    },

    // Mint account facts straight from chain: authorities, supply, decimals,
    // and Token-2022 extensions when present.
    async getMintInfos(mints) {
      const out = new Map();
      const evidence = [];
      for (let i = 0; i < mints.length; i += 100) {
        const batch = mints.slice(i, i + 100);
        const { result, evidence: ev } = await call("getMultipleAccounts", [
          batch,
          { encoding: "jsonParsed" },
        ]);
        evidence.push(ev);
        const values = result?.value ?? [];
        batch.forEach((mint, index) => {
          const account = values[index];
          const info = account?.data?.parsed?.info;
          if (!account || !info) {
            out.set(mint, null);
            return;
          }
          const extensions = Array.isArray(info.extensions)
            ? info.extensions.map((ext) => ext?.extension).filter(Boolean)
            : [];
          out.set(mint, {
            ownerProgram: account.owner ?? null,
            mintAuthority: info.mintAuthority ?? null,
            freezeAuthority: info.freezeAuthority ?? null,
            supply: info.supply ?? null,
            decimals: info.decimals ?? null,
            isInitialized: info.isInitialized ?? null,
            extensions,
          });
        });
      }
      return { mints: out, evidence };
    },
  };
}
