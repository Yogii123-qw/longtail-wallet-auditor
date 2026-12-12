# LongTail Wallet Auditor

A read-only agent that audits the health of a Solana wallet. Paste a public wallet address and the agent reads its token accounts from Solana RPC, checks mint and freeze authority on chain, pulls holder concentration, pool quality, and price data from the CoinGecko API, then ranks each token with a deterministic risk score. Every figure carries evidence: the endpoint it came from, the fetch time in UTC, and a SHA-256 hash of the upstream response.

Built during the CoinGecko Long Tail Hackathon, AI Agents track, starting 4 December 2026. This is a new project built inside the hackathon window.

## What it does

The audit runs in fixed steps. It validates the address as a 32 byte base58 public key before any network call. It reads the SOL balance and the SPL Token and Token-2022 token accounts from Solana RPC and drops zero balances. When CoinGecko is connected, it prices the holdings in one batch call so the full audit cap of 25 tokens keeps the most valuable positions, and it reports how many mints were skipped by the cap. For each audited mint it fetches CoinGecko token info and top holders, and it reads the mint account directly from Solana to verify mint authority, freeze authority, supply, decimals, and Token-2022 extensions. Where CoinGecko and the chain disagree on authority, the token card shows a flag instead of silently picking one side.

The output is a ranked token list, a downloadable markdown memo, and a JSON snapshot. A previous snapshot can be imported on a later visit, and the next audit shows a diff of score, holder count, authority, and price per token. Nothing is stored on the server. There is no database, no wallet connection, no signing, and no transaction path anywhere in the code.

## Risk score

The score runs from 0 to 100 and higher means riskier. Weights are fixed in `src/scoring.js` and were set before any demo wallet was audited:

- Top 10 holder concentration, 25 points. Ten percent or less in the top 10 holders scores 0, eighty percent or more scores the full weight.
- Pool quality, 25 points, from the pool component of the CoinGecko GT score details, with the overall GT score as fallback.
- Active authority, 20 points. Ten for a live mint authority, ten for a live freeze authority, read from Solana RPC first.
- Holder count, 15 points on a log scale. Ten thousand holders or more scores 0, ten or fewer scores the full weight.
- Market movement, 15 points, split between absolute 24 hour price change and 24 hour volume on a log scale.

Missing data is never replaced with a guess. A component without input data is null, the final score is normalized over the weights that were available, and each token shows its data coverage percentage. A token with fewer than three available components is reported as not scored. The score is a triage heuristic, not a safety guarantee and not financial advice. Holder data from CoinGecko is beta data, and token names and symbols are source metadata rather than proof of authenticity.

## How Coingecko API is used

On-chain data powered by [GeckoTerminal](https://www.geckoterminal.com) via the [Coingecko](https://www.coingecko.com/en/api) API. Data powered by Coingecko. Three onchain endpoints drive the product:

- `GET /onchain/simple/networks/solana/token_price/{addresses}` with market cap, 24 hour volume, 24 hour price change, and total reserve flags. This prices every holding in one call, decides which 25 tokens get a full audit, and feeds the market component of the score.
- `GET /onchain/networks/solana/tokens/{mint}/info` for the GT score and its pool detail, holder count and distribution, metadata, and the CoinGecko view of mint and freeze authority.
- `GET /onchain/networks/solana/tokens/{mint}/top_holders?holders=10` for top holder concentration, summed from the returned percentages.

The API key is read from the `COINGECKO_API_KEY` server environment variable and sent as a request header. It never reaches the browser, the repository, or the logs. Responses are cached on the server with a 60 second TTL for prices and a 600 second TTL for token info and top holders, and cached evidence is labeled as cached with its original fetch time. A 429 response is retried once after the server retry delay. Other failures surface per token as honest errors while the rest of the audit completes.

Without a key, the interface states that CoinGecko is not connected and market figures are absent. The Solana side of the audit still runs, and tokens are shown unscored rather than filled with invented numbers.

## How Solana is used

Solana RPC is the source of truth for what the wallet holds and what the mint allows:

- `getBalance` for the SOL balance.
- `getTokenAccountsByOwner` for both the SPL Token program and the Token-2022 program, parsed by the RPC node so both layouts are handled by chain software.
- `getMultipleAccounts` on the mint accounts for mint authority, freeze authority, supply, decimals, and Token-2022 extensions.

All calls are read-only. The default endpoint is the public Solana mainnet RPC, replaceable through `SOLANA_RPC_URL`. If the RPC fails, the audit stops with a clear error. If only the mint check fails, the authority column is marked unavailable and that score component is dropped instead of guessed.

## Run it locally

Requirements: Node.js 18 or newer. There are no dependencies to install.

```sh
cp .env.example .env
# Set COINGECKO_API_KEY in your shell environment before starting.
npm start
```

Then open `http://localhost:3000`. The server reads configuration from environment variables only:

- `COINGECKO_API_KEY`: CoinGecko API key, server-side only.
- `COINGECKO_API_BASE`: optional, defaults to the pro API host used by Analyst plan keys. Demo keys use `https://api.coingecko.com/api/v3`.
- `COINGECKO_API_KEY_HEADER`: optional, defaults to `x-cg-pro-api-key`. Demo keys use `x-cg-demo-api-key`.
- `SOLANA_RPC_URL`: optional, defaults to the public Solana mainnet endpoint.
- `PORT`: optional, defaults to 3000.

Run the test suite with:

```sh
npm test
```

The tests cover base58 validation, the scoring components and normalization, cache expiry, CoinGecko error handling for 401, 429, and 5xx responses, Solana response parsing, a full audit against stub clients, the no-key honesty path, and snapshot diffing. Test fixtures are labeled as fixtures and are never shown as live data.

## Project layout

```text
server.js            HTTP server, API routes, static files, rate limit
src/audit.js         Audit orchestration, ranking, snapshot diff
src/solana.js        Solana RPC client, read-only
src/coingecko.js     CoinGecko client, key header, cache, retry
src/scoring.js       Deterministic risk score and fixed weights
src/memo.js          Markdown memo generation
src/evidence.js      Evidence records and SHA-256 hashing
src/base58.js        Base58 decode and Solana address validation
src/cache.js         TTL cache
public/              Browser interface, no build step
tests/               Node test runner suites
docs/                Architecture notes and demo script
```

## Screenshots

Desktop and mobile views of the current local build are in `docs/screenshots/`. They were captured without a CoinGecko key connected, which the interface states plainly. Screenshots with live CoinGecko data will replace them once a key is configured on the demo server.

## License

MIT. See `LICENSE`.
