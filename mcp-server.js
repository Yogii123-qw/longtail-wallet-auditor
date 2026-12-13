// MCP stdio entry point: npm run mcp
// Reads newline-delimited JSON-RPC from stdin, writes responses to
// stdout. Diagnostics never go to stdout, they would corrupt the
// protocol stream. The CoinGecko key is read from the environment
// only and is never accepted as a tool argument.
import { createInterface } from "node:readline";
import { createSolanaClient, DEFAULT_RPC_URL } from "./src/solana.js";
import { createCoinGeckoClient, DEFAULT_API_BASE, DEFAULT_KEY_HEADER } from "./src/coingecko.js";
import { auditWallet } from "./src/audit.js";
import { handleMcpLine } from "./src/mcp.js";

const solana = createSolanaClient({ rpcUrl: process.env.SOLANA_RPC_URL || DEFAULT_RPC_URL });
const coingecko = createCoinGeckoClient({
  apiKey: process.env.COINGECKO_API_KEY || "",
  apiBase: process.env.COINGECKO_API_BASE || DEFAULT_API_BASE,
  keyHeader: process.env.COINGECKO_API_KEY_HEADER || DEFAULT_KEY_HEADER,
});

const rl = createInterface({ input: process.stdin, terminal: false });
for await (const line of rl) {
  if (!line.trim()) continue;
  const out = await handleMcpLine(line, {
    audit: (address) => auditWallet(address, { solana, coingecko }),
  });
  if (out !== null) process.stdout.write(`${out}\n`);
}
