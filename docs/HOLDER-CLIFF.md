# Holder cliff: what it measures and what it does not

A risk score can look calm while the exit door is small. The holder
cliff puts two measured figures next to each other for every audited
token: the dollar value controlled by the top ten holders, and the
pool reserve that would have to absorb a coordinated exit by those
holders. Both figures come from CoinGecko onchain data already fetched
for the audit. No extra upstream call is made for this check.

## Per token figure

Each token card shows market cap in USD, pool reserve in USD, and the
top ten holder value against pool reserve. When CoinGecko returns no
figure for a token, the card reads not available. A missing figure is
never shown as zero and never treated as safe.

## Wallet level aggregate

The summary card and the downloadable memo roll the per token figures
up to wallet level. The aggregate reports how many tokens were
measured, how many were unknown, the band counts, the total top ten
holder value in USD, the total summed pool reserve in USD, the
aggregate multiple of total top ten value over summed pool reserve,
and the worst token by that measure. Flagged and unknown counts are
stated beside the aggregate, so a reader can see how much of the
wallet the number actually covers.

When no token in the wallet has a measured figure, the aggregate is
null and the interface reads not available. The product does not
report zero risk for a wallet it could not measure.

## Where to see it

The summary card on the audit page carries the aggregate with its
unit, times summed reserve. The memo carries a holder cliff section
listing flagged tokens in descending reserve multiple order, the
unknown count, and the wallet rollup aggregate line with flagged,
unknown, and worst token. The ranked CSV carries the per token
figures in rank order for spreadsheet triage.

## Limits, stated plainly

Holder data from CoinGecko is beta data. The cliff is a triage
heuristic, not financial advice and not a safety guarantee. It does
not simulate an exit, does not predict price impact, and does not
certify that a position can be sold. It answers one narrow question
with measured inputs: how large is the top ten holder value next to
the pool reserve that exists today, and how much of the wallet could
not be measured at all.

## Judge pass check

Run one audit on a small public wallet. Pass when the summary card
shows the holder cliff aggregate with flagged and unknown counts, at
least one token card shows market cap, pool reserve, and top ten
value against pool reserve or an honest not available, and the
downloaded memo contains the holder cliff section and the aggregate
line. Fail when any missing figure reads as zero.
