# Architecture

One Node.js process serves the browser interface and the audit API. There are no runtime dependencies and no build step, so a judge can run the project with Node.js 18 or newer and one command.

## Request flow

1. The browser posts a wallet address to `POST /api/audit`, optionally with a previous snapshot JSON.
2. The server validates the address as a 32 byte base58 public key. Invalid input returns HTTP 400 with zero upstream calls.
3. Solana RPC reads run first: SOL balance, then SPL Token and Token-2022 token accounts in parallel. Zero balances are dropped and accounts are grouped by mint.
4. When a CoinGecko key is configured, one batch token price call prices up to 100 mints. Holdings are ordered by USD value and capped at 25 for the full audit. Without a key, ordering falls back to token amount and the result labels the basis.
5. Mint accounts for the audited set are read from Solana RPC in one `getMultipleAccounts` call per 100 mints.
6. CoinGecko token info and top holders are fetched per mint through a small concurrency pool, with server-side caching and one retry on HTTP 429.
7. Each token is scored deterministically from the available components. Tokens are ranked by score descending, unscored tokens last.
7b. The holder cliff compares, per token, the dollar value the top
ten holders control against the pool reserve from CoinGecko, and
sums both sides across the wallet into one aggregate with flagged
and unknown counts. A missing figure makes that token unknown for
the cliff. Unknown is reported as unknown, never as zero, and no
exit simulation is claimed. The cliff sits beside the risk score and
does not change its fixed weights.
8. The response carries the ranked tokens, step log, evidence records, an optional snapshot diff, and a markdown memo. The browser renders it without storing anything server-side.
8b. The result header carries the finish time and the age of the
result. A failed audit never replaces a previous result. The failure
message names the kept result by wallet, finish time, and age, and
anything past the 15 minute freshness window is labelled stale, so
an old table is never read as the answer for a newly submitted
address.

## Boundaries

- The CoinGecko key exists only in the server environment and in the outgoing request header. Evidence records store endpoint paths and RPC method names, never full URLs, so a key embedded in an RPC URL cannot leak through evidence.
- Static files are served from a fixed `public` directory with a path traversal guard, a content security policy, and no inline scripts.
- All dynamic values in the browser are HTML-escaped before insertion, including token names and symbols from upstream metadata.
- Audits are rate limited per client address to protect the public RPC endpoint and the CoinGecko quota.
- Failure handling is per source. A CoinGecko failure marks the affected figures unavailable and keeps the chain results. A Solana token account failure stops the audit with a clear error, because the holding list itself is unknown.

## Health contract

GET /api/health returns ok, the service name, whether CoinGecko is
connected, the Solana RPC host, the server time in UTC, the deployed
commit, and a features list. A judge can confirm the live build is
current without login: the commit matches the public repository main
branch and the features list includes in-page-verify, copy-receipt,
print-report, share-card, fail-closed-scoring, keyboard-access,
honest-audit-errors, result-freshness, and holder-cliff. A health response without
the commit and features fields is an older build.

## Design direction

Technical dark dashboard by default, with a light theme toggle. One accent color, risk states in semantic colors with text labels, tabular mono numerals for figures, and the audit tool as the first screen rather than a marketing hero. Component vocabulary is fixed: banner, panel, summary card, token card, metric, evidence list. Motion is limited to press feedback and a loading skeleton, with a reduced motion fallback.
