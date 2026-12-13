# How this entry differs, with evidence a judge can check

This page states only differences that can be checked in the public
repository, the live demo after redeploy, or the downloaded audit
outputs. Where a rival feature could not be verified from public
material available to the team, the cell says not verified instead
of guessing.

| Check | LongTail Wallet Auditor | Risk Sentinel | Gecko Sentinel |
| --- | --- | --- | --- |
| Live demo a judge can open | Yes, public URL, no login | Yes, live, with MCP | Not verified |
| Read-only boundary | No wallet connection, no signing, no transaction path | Not verified | Not verified |
| Holder cliff per token | Top ten holder value against pool reserve on the token card | Not verified | Not verified |
| Wallet cliff aggregate | Total top ten value over summed pool reserve, flagged and unknown counted, worst token named | Not verified | Not verified |
| Missing data handling | Not scored below three components, missing figures read not available, coverage shown | Not verified | Not verified |
| Evidence per figure | Endpoint, fetch time in UTC, SHA-256 hash, Merkle root manifest with in-page and offline verification | Not verified | Not verified |
| Change over time | Snapshot import with diff, change alerts, authority and concentration drift | Not verified | Not verified |
| Exports | Ranked CSV with formula injection guard, memo with holder cliff section, JSON snapshot, evidence manifest | Not verified | Not verified |
| MCP for AI agents | Live HTTP route POST /api/mcp plus stdio server in the repo, eight read-only tools including offline authority_drift between two audits, check_first triage, exit_stress exit-liquidity stress, and verify_groundedness evidence-trace checks from one audit, honest read-only annotations, key from environment only | Yes, live, with MCP | Not verified |
| Mechanical check | 249 local tests, no key needed for the suite | Not verified | Not verified |
| Cost to run | Zero, no dependencies to install, Node.js 18 or newer | Not verified | Not verified |

The claim is narrow. This entry does not claim to be superior to a
live rival product. It claims that every figure it shows can be
traced to a hashed upstream response, that missing data stays
visible instead of becoming zero, and that the holder cliff makes
exit size a measured wallet level number rather than a feeling.
Each of those claims has a pass check in the judge runbook.
