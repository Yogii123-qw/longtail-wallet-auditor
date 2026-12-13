# Demo script, under three minutes

Target runtime 2 minutes 40 seconds. Record only from the public demo
with live CoinGecko data connected. No key, environment screen, or
account page may appear in any frame. Replace bracketed values with the
real figures on screen. If a figure is missing, say the coverage line
instead of inventing a number.

## 0:00 to 0:20, the problem

Screen: demo home page, attribution line visible.
Say: "If you hold long tail tokens on Solana, the risk is rarely the
price. It is a live mint authority, a freeze authority, ten wallets
holding most of the supply, or a pool too thin to exit. LongTail Wallet
Auditor checks all of that for your whole wallet, read-only, before you
sign anything."

## 0:20 to 0:45, the agent works alone

Screen: paste a public wallet address, press run, step status visible.
Say: "I paste a public wallet address. No wallet connection, no
signature. The agent reads the token accounts from Solana RPC, prices
the holdings in one CoinGecko batch call, then audits up to twenty-five
tokens. Anything skipped by the cap is counted on screen, not hidden."

## 0:45 to 1:20, the ranked result

Screen: summary row, set the risk band filter to Severe, switch Sort tokens to Highest value and back to Risk rank, then the highest risk token card.
Say: "Here is the result, ranked by risk. I filter to the Severe band, and I can re-sort the same list by value, score, or lowest data coverage without losing a token. Missing figures sort last, never as zero. This token scores [score] out
of one hundred, with [coverage] percent data coverage. Top ten holders
control [percent] percent, and the largest holder alone holds [largest]
percent. The partial top-ten HHI is [hhi], so the shape of the
concentration is visible, not just the sum. The pool quality component
comes from the GT
score. And this authority state was read directly from the Solana mint
account, not from a price feed. Where CoinGecko and the chain disagree,
the card flags it instead of picking a side."

## 1:20 to 1:50, grounded numbers and holder cliff

Screen: expand the evidence section on the highest risk card, then
scroll to the Holder cliff aggregate panel.
Say: "Every figure traces to a response. Endpoint, fetch time in UTC,
and a SHA-256 hash of the upstream data. Missing data lowers
coverage. It is never replaced with a guess. This panel is the holder
cliff. It puts the dollar value the top ten holders control next to
the pool reserve that would have to absorb a coordinated exit, per
token and summed across the wallet. Flagged tokens are flagged,
unknown tokens are unknown because a figure was missing, and unknown
is shown as unknown, never as zero. It is a comparison of two
measured figures, not an exit simulation."

## 1:50 to 2:25, memo and change over time

Screen: download the evidence manifest, import it back in the Verify
an evidence manifest panel on the same page, show the intact verdict,
then import the earlier snapshot and show the alerts.
Say: "The whole evidence trail folds into one Merkle root. Anyone can
verify the downloaded manifest right here in the page, no upload and
no API key, and the verdict names any mismatch. One click copies a
short audit receipt with bands, verdicts, the check-first queue, and
the evidence Merkle root. Print report opens the evidence sections
for a clean paper or PDF record. Run it again later with the snapshot
imported, and fixed rules flag what changed. Nothing is stored on
the server."

## 2:25 to 2:40, limits and close

Screen: attribution line and limits text.
Say: "This is a triage heuristic, not financial advice. Holder data is
beta, and the agent never signs or moves funds. LongTail Wallet
Auditor: know which tokens in your wallet deserve a second look, with
the evidence attached. Data powered by CoinGecko."

Manifest check without a clone: download the evidence manifest from the audit, import it in the Verify an evidence manifest panel on the same page, and read the verdict. The page recomputes every leaf, the Merkle root, and the manifest hash locally with WebCrypto. Edit one field in a copy and import the copy to see the mismatch named. The CLI check, npm run verify, remains available from a clone.
