# LongTail Wallet Auditor

A read-only agent that audits the health of a Solana wallet. Paste a public wallet address and the agent reads its token accounts from Solana RPC, checks mint and freeze authority on chain, pulls holder concentration, pool quality, and price data from the CoinGecko API, then ranks each token with a deterministic risk score. Every figure carries evidence: the endpoint it came from, the fetch time in UTC, and a SHA-256 hash of the upstream response.

Built during the CoinGecko Long Tail Hackathon, AI Agents track, starting 4 December 2026. This is a new project built inside the hackathon window.

Who it is for: a Solana holder with many long tail tokens who needs to know, before signing anything, which holdings carry a live mint or freeze authority, concentrated holders, or thin pool quality. One paste, one ranked answer, with the evidence attached to every figure.

Judge path, about one minute: open the live demo, paste a public wallet address, run the audit, open the highest risk token, expand its evidence section, then download the memo or the ranked CSV, copy the audit receipt, or print the report to paper or PDF with evidence sections opened. No login, no wallet connection, and no signature are requested at any step. To run it yourself instead, follow "Run it locally" below. The test suite runs with `npm test` and needs no key.

## What it does

The audit runs in fixed steps. It validates the address as a 32 byte base58 public key before any network call. It reads the SOL balance and the SPL Token and Token-2022 token accounts from Solana RPC and drops zero balances. When CoinGecko is connected, it prices the holdings in one batch call so the full audit cap of 25 tokens keeps the most valuable positions, and it reports how many mints were skipped by the cap. For each audited mint it fetches CoinGecko token info and top holders, and it reads the mint account directly from Solana to verify mint authority, freeze authority, supply, decimals, and Token-2022 extensions. Where CoinGecko and the chain disagree on authority, the token card shows a flag instead of silently picking one side.

The output is a ranked token list that can be filtered by risk band (Severe, High, Moderate, Lower, Not scored), searched by symbol, name, or mint, and sorted by risk rank, highest value, highest score, or lowest data coverage (missing figures sort last and are never treated as zero), a downloadable markdown memo, a ranked CSV for spreadsheet triage, and a JSON snapshot. The CSV carries one row per audited token in rank order with score, coverage, value, price, 24 hour change and volume, market cap, pool reserve, concentration, and authority state. Each token card shows the same CoinGecko market cap and pool reserve figures, shown as not available when CoinGecko returns none. Token names and symbols are source metadata, so string cells are quoted and guarded against spreadsheet formula injection before download. A previous snapshot can be imported on a later visit, and the next audit shows a diff of score, holder count, authority, and price per token. Nothing is stored on the server. There is no database, no wallet connection, no signing, and no transaction path anywhere in the code.

## Risk score

The score runs from 0 to 100 and higher means riskier. Weights are fixed in `src/scoring.js` and were set before any demo wallet was audited:

- Top 10 holder concentration, 25 points. Ten percent or less in the top 10 holders scores 0, eighty percent or more scores the full weight.
- Pool quality, 25 points, from the pool component of the CoinGecko GT score details, with the overall GT score as fallback.
- Active authority, 20 points. Ten for a live mint authority, ten for a live freeze authority, read from Solana RPC first.
- Holder count, 15 points on a log scale. Ten thousand holders or more scores 0, ten or fewer scores the full weight.
- Market movement, 15 points, split between absolute 24 hour price change and 24 hour volume on a log scale.

Missing data is never replaced with a guess. Upstream values outside their valid range, such as a negative holder concentration, a pool score above 100, or a price change below minus 100 percent, are treated as missing rather than clamped into the safest value. A component without valid input data is null, the final score is normalized over the weights that were available, and each token shows its data coverage percentage. A token with fewer than three available components is reported as not scored. The score is a triage heuristic, not a safety guarantee and not financial advice. Holder data from CoinGecko is beta data, and token names and symbols are source metadata rather than proof of authenticity.

## Evidence manifest

Each audit folds every evidence record into one tamper-evident manifest. A leaf is the SHA-256 of the canonical JSON encoding of the six evidence fields (source, endpoint, fetch time, status, cache flag, body hash). Records are deduped and sorted before hashing, so the Merkle root does not depend on fetch completion order. The manifest also carries its own hash over the version, algorithm, wallet, finish time, leaf hashes, and root.

The audit page offers the manifest as a JSON download next to the memo and snapshot. The same page also verifies an imported manifest locally with WebCrypto, with no upload, no API key, and no clone: use the Verify an evidence manifest panel, which recomputes every leaf, the Merkle root, and the manifest hash and names each mismatch. Anyone can also check it offline from a clone of this repository:

```sh
npm run verify -- wallet-audit-evidence-manifest.json
```

A clean manifest prints `"ok": true` with the wallet, leaf count, and Merkle root, and exits 0. A tampered manifest exits 1 and names each mismatch. A missing or unreadable file exits 2. Editing, adding, or removing any evidence record after the audit changes a leaf, the root, and the manifest hash, and verification reports the mismatch. The manifest proves the evidence set was not changed after the audit. It does not prove the upstream data itself was correct, and it is not a signature.

## Concentration profile and change alerts

The top-10 holder sum alone hides the shape of concentration. One holder at 70 percent and ten holders at 7 percent each sum to the same 70 percent. Each token card therefore also shows the largest holder, the top 3 share, and a partial top-10 Herfindahl-Hirschman Index: the sum of squared percentage shares over the returned top holder rows, on the 0 to 10000 scale, labeled Lower below 1500, Moderate from 1500 to 2500, and High above 2500. It is a lower bound on full concentration because holders outside the returned rows are not counted, and it does not change the risk score.

Importing a previous snapshot also produces deterministic change alerts, not just a diff table. Rules are fixed in `src/alerts.js`: mint or freeze authority active now and revoked in the snapshot is critical, a risk score worsening of 10 points or more, a holder count fall of 20 percent or more, and a top-10 share rise of 10 percentage points or more are high, a price fall of 50 percent or more is a watch item, and authority revocation or a score improvement of 10 points or more is reported as info. Authority alerts need a chain read on both sides, and missing data on either side stays silent.

## Wallet rollup and check first queue

Above the token cards, the audit rolls the wallet up: band counts, active mint and freeze authority counts, priced value with its coverage percentage, value weighted risk, and the USD value sitting in tokens scoring 50 or more and 75 or more. Tokens without a CoinGecko price are excluded from value totals and counted in the coverage figure, never estimated. The check first queue then orders up to five tokens by measured urgency, score plus active authority, each with its reasons stated. It is an inspection order, not trade advice. The same rollup and queue appear in the downloadable memo.

## How CoinGecko API is used

On-chain data powered by [GeckoTerminal](https://www.geckoterminal.com) via the [CoinGecko](https://www.coingecko.com/en/api) API. Data powered by CoinGecko. Three onchain endpoints drive the product:

- `GET /onchain/simple/networks/solana/token_price/{addresses}` with market cap, 24 hour volume, 24 hour price change, and total reserve flags. This prices every holding in one call, decides which 25 tokens get a full audit, and feeds the market component of the score.
- `GET /onchain/networks/solana/tokens/{mint}/info` for the GT score and its pool detail, holder count and distribution, metadata, and the CoinGecko view of mint and freeze authority.
- `GET /onchain/networks/solana/tokens/{mint}/top_holders?holders=10` for top holder concentration, summed from the returned percentages.

The API key is read from the `COINGECKO_API_KEY` server environment variable and sent as a request header. It never reaches the browser, the repository, or the logs. Responses are cached on the server with a 60 second TTL for prices and a 600 second TTL for token info and top holders, and cached evidence is labeled as cached with its original fetch time. A 429 response is retried once after the server retry delay. Other failures surface per token as honest errors while the rest of the audit completes. If the audit request itself fails, the page names the actual failure (invalid address, rate limit, timeout, network loss, unreadable server response, or upstream failure) with a machine-readable error code from the API, and only an invalid address marks the address field invalid. A failed audit never replaces a previous result, and the failure message names that kept result by wallet, finish time, and age, with anything past the 15 minute freshness window labelled stale, so an old table is never read as the answer for a newly submitted address. The result header states the same age beside the finish time.

Without a key, the interface states that CoinGecko is not connected and market figures are absent. The Solana side of the audit still runs, and tokens are shown unscored rather than filled with invented numbers.

## How Solana is used

Solana RPC is the source of truth for what the wallet holds and what the mint allows:

- `getBalance` for the SOL balance.
- `getTokenAccountsByOwner` for both the SPL Token program and the Token-2022 program, parsed by the RPC node so both layouts are handled by chain software.
- `getMultipleAccounts` on the mint accounts for mint authority, freeze authority, supply, decimals, and Token-2022 extensions.

All calls are read-only. The default endpoint is the public Solana mainnet RPC, replaceable through `SOLANA_RPC_URL`. If the RPC fails, the audit stops with a clear error. If only the mint check fails, the authority column is marked unavailable and that score component is dropped instead of guessed.

## MCP server for AI agents

The same auditor is exposed to MCP clients over stdio and over HTTP on the live demo, with no added dependencies. The HTTP route takes one JSON-RPC message per POST, so a judge or an agent can list and call the tools without cloning the repo:

```sh
npm run mcp
curl -s https://longtail-wallet-auditor.vercel.app/api/mcp \
  -H 'content-type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
```

Eight read-only tools are listed by `tools/list`: `audit_wallet` for a public Solana address, `explain_scoring` for the fixed weights and honesty rules, `holder_cliff` for top ten holder value against pool reserve from measured inputs, `verify_manifest` for offline evidence manifest checks, `authority_drift` for authority and concentration changes between two audits offline, `check_first` for the wallet rollup and inspection queue from one audit's token rows offline, with bands derived from measured values so a spoofed label cannot soften the queue, and `exit_stress` for exit liquidity from one audit's token rows offline: position value in USD against pool reserve in USD, days to exit at 10 percent of 24 hour volume, and trapped value share, with missing reserve counted unknown and a no-volume position flagged explicitly instead of a fake day count, and `verify_groundedness` for the evidence trace behind one audit's figures offline: a CoinGecko or GeckoTerminal record and a Solana record per token, valid SHA-256, 2xx status, and freshness against a required explicit reference time, with source names anchored so a spoofed substring source does not count and missing evidence reported ungrounded, never guessed. The offline row tools refuse duplicate mints rather than double counting a rollup, a drift index, or a trapped position, because merging conflicting rows would be a guess. Authority drift also refuses a top10Hhi outside 0 to 10000 instead of reading an impossible value as a concentration surge, exit stress refuses negative USD figures, and control characters in a mint, symbol, authority, or extension name cannot forge lines in an agent transcript. The CoinGecko key is read from the server environment only. It is never accepted as a tool argument, and no tool can connect a wallet, sign, or move funds. Invalid addresses are refused before any network call, and upstream failures return as named tool errors instead of ending the server. Over HTTP, audit_wallet shares the same per-visitor rate limit as the audit form, a non-JSON body is refused as 415, and a notification answers 202 with no body.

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

Judges can verify the live demo, the local run, and the three minute demo script step by step in [docs/JUDGE-RUNBOOK.md](docs/JUDGE-RUNBOOK.md), with a pass or fail check per step.

Run the test suite with:

```sh
npm test
```

The tests cover base58 validation, the scoring components and normalization, cache expiry, CoinGecko error handling for 401, 429, and 5xx responses, Solana response parsing, a full audit against stub clients, the no-key honesty path, snapshot diffing, the concentration profile, change alerts, the wallet rollup and check first queue, authority and concentration drift, exit-liquidity stress, the groundedness verifier, the why-this-score driver ranking, and the verify command exit codes. The suite is 249 tests, including a seeded adversarial scoring sweep over 200 hostile inputs with hand-derived expectations, keyboard access contracts for the file imports, the 1200x630 share card and web manifest contract, the print report that opens evidence details for paper and restores them after, parity between the in-page verifier and the server verifier on the same manifest, the copyable audit receipt with hostile-symbol line-forgery guard, the brand logo in the page header, every judge-facing static asset serving with its content type, and HTTP boundary behavior: forwarded-visitor rate limiting with a Retry-After header naming seconds left in the window, honest cache policy for unhashed assets, HEAD responses, sibling-prefix path traversal refusal, and client body errors as 400 and 413 instead of 500, wrong methods as 405 with an Allow header instead of a static 404, and a non-JSON audit body refused as 415 before parsing, an unknown API route as a JSON 404 with a not_found code for any method, static assets carrying a strong ETag so revalidation answers 304 without a body, and the MCP stdio server: initialize, tools/list with eight read-only tools, hand-derived holder cliff, authority drift, check-first urgency, exit-stress trapped and orderly values, and verify-groundedness value share with spoofed-source and stale-by-omission refusal, duplicate-mint refusal on the offline row tools, impossible-HHI refusal, negative-USD refusal on the offline row tools and at the audit boundary, where a negative price, market cap, reserve, or volume reads as unknown instead of a negative portfolio while zero stays valid, out-of-range GT score and 24 hour change read as unknown, a fractional, string, negative, or unsafe-integer holder count reads as unknown while zero and large safe integers stay valid, at the audit boundary with boundary values valid and a corrupt pool score falling back to a valid GT score, and transcript line-forgery guard across the offline row tools, a README contract naming every listed tool, honest read-only annotations, address validation before any audit call, JSON-RPC error codes, a real pipe round trip, and the HTTP MCP route: initialize, tools/list, hand-derived holder cliff values, bad address refusal, 405 with Allow, 415 for a non-JSON body, 202 for a notification, and JSON-RPC error codes. Test fixtures are labeled as fixtures and are never shown as live data.

## Project layout

```text
server.js            HTTP server, API routes, static files, rate limit
src/audit.js         Audit orchestration, ranking, snapshot diff
src/solana.js        Solana RPC client, read-only
src/coingecko.js     CoinGecko client, key header, cache, retry
src/scoring.js       Deterministic risk score and fixed weights
src/memo.js          Markdown memo generation
src/csv.js           Ranked token CSV export, formula injection guard
src/evidence.js      Evidence records and SHA-256 hashing
src/manifest.js      Merkle root evidence manifest and offline verification
src/concentration.js Partial top-10 HHI concentration profile
src/alerts.js        Deterministic snapshot change alerts
src/portfolio.js     Wallet rollup, value at risk, check first queue
src/drift.js         Authority and concentration drift against a snapshot
src/exit.js          Exit-liquidity stress against pool reserve and volume
src/grounded.js      Groundedness verifier over hashed evidence records
src/drivers.js       Why-this-score driver ranking over the five components
scripts/verify-manifest.js  Offline manifest check, npm run verify
mcp-server.js        MCP stdio server entry point, npm run mcp
src/mcp.js           MCP JSON-RPC core, eight read-only tools
src/base58.js        Base58 decode and Solana address validation
src/cache.js         TTL cache
public/              Browser interface, no build step (filter.js holds the tested token filter and sort, verify.js the tested in-page manifest verifier)
tests/               Node test runner suites
docs/                Architecture notes, demo script, judge runbook,
                     holder cliff method, and differentiation evidence
```

## Why each score

A score without its reasons asks for trust. Every token card therefore shows a Why this score breakdown: the five fixed components ranked by earned points, each with its points against its fixed weight, its share of the earned points, and a bar scaled to its own weight, plus the top driver named in plain text. Missing components are listed as missing and were not guessed, and a token where no component earned points says so instead of showing shares. The same ranking appears in the downloadable memo. The breakdown is computed by a pure deterministic function over the existing components, with ties broken by larger weight then fixed order, and it explains the score without changing the fixed weights.

## Authority and concentration drift

Importing a previous snapshot also runs a drift check that the score alone cannot show. Per mint, the auditor compares mint and freeze authority identity between the two audits: an authority that was revoked and is active again is critical, an authority that changed hands is high, and a revocation is reported as info. Newly added Token-2022 extensions are flagged, with permanent delegate, transfer hook, and similar control extensions rated high. A partial top-10 HHI rise of 500 points or more is high, 250 or more is a watch item. Tokens without a chain read on either side are counted as unknown and never guessed. The result is a drift index from 0 to 100 with a plain verdict, shown in the interface and the memo. Drift sits beside the risk score and does not change its fixed weights.

## Exit-liquidity stress

A good risk score does not mean a position can be sold. The auditor also compares each position with the pool that would have to absorb it: value against total reserve from CoinGecko onchain data, and orderly-exit days at 10 percent of 24h volume. A position over a fifth of its pool is critical, over 5 percent is high, and a position with no recorded volume has no visible exit market. The wallet summary reports trapped value and its share of priced value. Tokens without value or reserve data are counted unknown and never shown as easy exits. Exit stress sits beside the risk score and does not change its fixed weights.

## Holder cliff

Holder cliff. Each token card also shows the dollar value the top
ten holders control next to the pool reserve that would have to
absorb a coordinated exit, with market cap and pool reserve in USD,
or not available when CoinGecko returns no figure. The summary card
and the memo aggregate this to wallet level: measured and unknown
counts, band counts, total top ten value against summed pool
reserve, the aggregate multiple, and the worst token. With no
measured token the aggregate reads not available, never zero risk.
Full method and limits: docs/HOLDER-CLIFF.md. How this entry
differs, with checkable evidence: docs/DIFFERENTIATION.md.

## Groundedness check

The track asks whether the agent acts reliably and whether its answers are grounded in data. The auditor checks itself: every token must carry both a CoinGecko onchain evidence record and a Solana RPC evidence record, and every record must name its endpoint, its fetch time, a 2xx status, and the SHA-256 hash of the response body. A token with no evidence is critical and its figures are called ungrounded in plain text. Evidence older than 15 minutes is flagged stale, cached evidence is noted and still hash-verified. The wallet summary reports the grounded share by token count and by priced value, so a judge can see exactly how much of the audit traces to hashed upstream data. Groundedness sits beside the risk score and does not change its fixed weights.

## Screenshots

Desktop and mobile views in `docs/screenshots/` show an earlier layout captured without a CoinGecko key connected, which the interface states plainly. They are layout references, not live-data proof. To confirm the live demo runs this build, read the banner at the top of the demo page: it names the serving build commit and feature count, including holder cliff, from `/api/health`. A banner that reports no build stamp, or a feature list without `holder-cliff` and `build-stamp`, is an older build than this repository. Result screenshots from a live audit are captured separately for the submission.

## License

MIT. See `LICENSE`.
