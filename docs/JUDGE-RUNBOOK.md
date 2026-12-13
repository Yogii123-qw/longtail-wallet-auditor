# Judge runbook: LongTail Wallet Auditor

This runbook lets a judge verify the entry cold, in order, with a pass
or fail result at each step. It covers the live demo first, then the
local run, then the three-minute demo recording script.

Live demo: https://longtail-wallet-auditor.vercel.app/
Health check: https://longtail-wallet-auditor.vercel.app/api/health
Public repo: https://github.com/Yogii123-qw/longtail-wallet-auditor

## Step 1: Live demo, no login, no wallet connection

1. Open the health check. Pass: the response shows "ok": true and
   "coingeckoConnected": true, with a fresh UTC time, a version, a
   commit field, and a features list that includes "in-page-verify".
   The features list is how you confirm the current build is live.
2. Open the live demo. Pass: the page asks for a public Solana wallet
   address and states that there is no wallet connection, no signing,
   and no funds move. The project logo image loads at the top of the page beside the
   project name, and /logo.png, /logo-mark.png, /og.png, and /site.webmanifest each
   return 200 instead of 404.
3. Paste a public Solana wallet address that holds several tokens and
   run the audit. Pass: a ranked token list appears. Each token shows
   a risk score from 0 to 100 where higher means riskier, a risk band,
   a data coverage figure, and the five score components: top 10
   holder concentration (25), pool quality from GT score details
   (25), active mint or freeze authority (20), holder count (15), and
   24 hour price change with volume (15).
4. Check the honesty rules on screen. Pass: a token with fewer than
   three available components is shown as not scored, missing figures
   are shown as missing and lower the coverage figure, and holder data
   is labelled as beta data. The score is labelled a triage heuristic,
   not a safety guarantee and not financial advice.
5. Use the result controls. Pass: the Risk band filter and the search
   box narrow the list and the count line updates, the Sort tokens
   control reorders by risk rank, highest value, highest score, or
   lowest data coverage with missing figures last, and Download CSV
   saves wallet-audit-tokens.csv with one ranked row per token.
6. Check the evidence trail. Pass: figures carry their endpoint, fetch
   time, and SHA-256 hash, the drift, exit-liquidity stress, and
   groundedness panels are present, and a previous snapshot can be
   imported for diffing.
7. Check the holder cliff. Pass: the summary card shows the holder
   cliff aggregate with flagged and unknown counts and its unit,
   one token card shows market cap, pool reserve, and top ten value
   against pool reserve or an honest not available, and the
   downloaded memo contains the holder cliff section and the
   aggregate line naming the worst token. Fail: any missing figure
   reads as zero.

If an audit times out, the page says so by name and produces no
result. Retry once with a wallet that holds fewer tokens and note
the wallet size and the exact message shown. The same naming applies
to rate limits and upstream failures: only an invalid address is
reported as an address problem. Pass: a failure message never blames
a valid address and never replaces a previous result. When a previous
result stays on screen after a failure, the message names its wallet,
finish time, and age, and labels it stale past 15 minutes. Pass: the
kept table cannot be mistaken for a result for the address just
submitted. Do not
connect a wallet and do not sign anything at any step.

## Step 2: Run it locally from the README

Requirements: Node.js 18 or newer. There are no package dependencies
to install.

1. Clone the public repo and enter the project folder.
2. Run the test suite: npm test
   Pass: 191 tests, 191 pass, 0 fail. Run it a second time. Pass: the
   same result, which is the determinism check.
3. Set COINGECKO_API_KEY in your shell environment, then start the
   server: npm start
   Pass: the app serves locally, the health endpoint reports ok true
   and coingeckoConnected true, and one wallet audit completes with
   the same ranked output shape as the live demo.
4. Without a key, the health endpoint still reports ok true and
   coingeckoConnected false. That is the expected no-key state, not a
   crash.

## Step 3: Three-minute demo script

One event per beat, on the live demo, with a small public wallet.

- 0:00 to 0:20, the problem. A Solana holder with many long tail
  tokens cannot tell which holdings carry live mint or freeze
  authority, concentrated holders, or thin pool quality before
  signing anything.
- 0:20 to 0:40, paste the public wallet address and start the audit.
  State the boundary on camera: read-only, no wallet connection, no
  signing, no funds move.
- 0:40 to 1:20, the ranked list. Open the highest risk token and walk
  the five score components and the data coverage figure. Show one
  not-scored token and say why: fewer than three components, so the
  product refuses to guess.
- 1:20 to 1:50, evidence. Show the endpoint, fetch time, and SHA-256
  hash behind one figure, then the groundedness panel.
- 1:50 to 2:20, action. Filter to the Severe band, search one symbol,
  sort by highest value, then download the CSV and open it.
- 2:20 to 2:45, change over time. Import a previous snapshot and show
  the diff and drift panel.
- 2:45 to 3:00, limits. Holder data is beta, the score is a triage
  heuristic, token names are source metadata and not proof of
  authenticity. End on the health check showing coingeckoConnected
  true.

Recording pass bar: under three minutes, live data on screen, the
result table readable at phone width, no private wallet in frame, and
the video link opens for anyone with the link.

## How this maps to the judging criteria

Usefulness: one specific user, a holder triaging many long tail
tokens before signing, gets a ranked queue with reasons.
CoinGecko data at work: onchain price, token info with GT score and
holder distribution, and top holders feed the score directly, with
attribution shown next to the data.
Execution: the live demo runs without login, and step 2 above runs
from the README with the test suite as the mechanical check.
Solana integration: Solana RPC is the source of truth for holdings and
mint and freeze authority, read-only.
Design and demo: the script above is the three-minute story, problem
first, architecture last.

Manifest check without a clone: download the evidence manifest from the audit, import it in the Verify an evidence manifest panel on the same page, and read the verdict. The page recomputes every leaf, the Merkle root, and the manifest hash locally with WebCrypto. Edit one field in a copy and import the copy to see the mismatch named. The CLI check, npm run verify, remains available from a clone.
