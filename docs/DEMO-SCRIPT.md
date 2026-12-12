# Demo script, three minutes

1. Open the demo URL. Point at the connection banner. With a key configured it states that CoinGecko is connected and shows the attribution line.
2. Paste a public Solana wallet address that holds long tail tokens. Run the audit. Note that no wallet connection or signature is requested.
3. Walk the summary row: SOL balance, token accounts, nonzero mints, audited count, skipped count. Mention the 25 token cap and that skipped mints are counted, not hidden.
4. Open the highest risk token card. Read the score, the data coverage, top 10 holder concentration, GT score, holder count, and the authority state read from Solana RPC.
5. Expand the evidence section. Show the CoinGecko endpoints, fetch timestamps, and SHA-256 hashes. State that every figure on the card traces to one of these responses.
6. Download the memo and the snapshot. Re-run the audit with the snapshot imported to show the diff view.
7. Close on limits: the score is a heuristic, holder data is beta, missing data lowers coverage instead of being guessed, and the agent never signs or moves funds.
