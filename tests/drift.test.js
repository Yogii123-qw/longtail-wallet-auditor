import { test } from "node:test";
import assert from "node:assert/strict";
import { authorityDrift, driftMemoLines } from "../src/drift.js";

const tok = (mint, chain, extra = {}) => ({ mint, symbol: extra.symbol ?? mint, chain, ...extra });
const chain = (mintAuthority, freezeAuthority, extensions = []) => ({
  mintAuthority,
  freezeAuthority,
  extensions,
});

test("no change produces no findings and a clean verdict", () => {
  const rows = [tok("A", chain(null, null))];
  const r = authorityDrift(rows, rows);
  assert.equal(r.checkedCount, 1);
  assert.equal(r.findings.length, 0);
  assert.equal(r.driftIndex, 0);
  assert.match(r.verdict, /no authority/);
});

test("mint authority reappearing after revocation is critical", () => {
  const r = authorityDrift([tok("A", chain(null, null))], [tok("A", chain("Auth1", null))]);
  assert.equal(r.counts.critical, 1);
  assert.equal(r.findings[0].type, "mint_authority_added");
  assert.equal(r.driftIndex, 40);
});

test("freeze authority reappearing is critical", () => {
  const r = authorityDrift([tok("A", chain(null, null))], [tok("A", chain(null, "Frz1"))]);
  assert.equal(r.findings[0].type, "freeze_authority_added");
  assert.equal(r.counts.critical, 1);
});

test("authority changing hands is high, not critical", () => {
  const r = authorityDrift([tok("A", chain("Old", null))], [tok("A", chain("New", null))]);
  assert.equal(r.findings[0].type, "mint_authority_changed");
  assert.equal(r.counts.high, 1);
  assert.match(r.findings[0].detail, /Old to New/);
});

test("revocation is info and adds nothing to the index", () => {
  const r = authorityDrift([tok("A", chain("Old", "Frz"))], [tok("A", chain(null, null))]);
  assert.equal(r.counts.info, 2);
  assert.equal(r.driftIndex, 0);
});

test("risky extension added is high, benign extension added is watch", () => {
  const r = authorityDrift(
    [tok("A", chain(null, null, []))],
    [tok("A", chain(null, null, ["permanentDelegate", "metadataPointer"]))],
  );
  const byDetail = Object.fromEntries(r.findings.map((f) => [f.detail.split(": ")[1], f.severity]));
  assert.equal(byDetail.permanentDelegate, "high");
  assert.equal(byDetail.metadataPointer, "watch");
});

test("extension removed is info", () => {
  const r = authorityDrift(
    [tok("A", chain(null, null, ["transferHook"]))],
    [tok("A", chain(null, null, []))],
  );
  assert.equal(r.findings[0].type, "extension_removed");
  assert.equal(r.counts.info, 1);
});

test("HHI surge of 500+ is high, 250-499 watch, small moves silent", () => {
  const mk = (hhi) => [tok("A", chain(null, null), { concentration: { top10Hhi: hhi } })];
  assert.equal(authorityDrift(mk(1000), mk(1600)).findings[0].severity, "high");
  assert.equal(authorityDrift(mk(1000), mk(1300)).findings[0].severity, "watch");
  assert.equal(authorityDrift(mk(1000), mk(1100)).findings.length, 0);
  assert.equal(authorityDrift(mk(2000), mk(1400)).findings[0].type, "concentration_easing");
});

test("missing chain data on either side is unknown, never a finding", () => {
  const r = authorityDrift([tok("A", null)], [tok("A", chain("Auth1", null))]);
  assert.equal(r.unknownCount, 1);
  assert.equal(r.checkedCount, 0);
  assert.equal(r.findings.length, 0);
  assert.match(r.verdict, /drift unknown/);
  const r2 = authorityDrift([tok("A", chain(null, null))], [tok("A", null)]);
  assert.equal(r2.unknownCount, 1);
  assert.equal(r2.findings.length, 0);
});

test("new holdings are skipped, they belong to the diff layer", () => {
  const r = authorityDrift([], [tok("NEW", chain("Auth1", "Frz1"))]);
  assert.equal(r.checkedCount, 0);
  assert.equal(r.findings.length, 0);
});

test("findings sort critical first, then mint, deterministically", () => {
  const before = [tok("B", chain(null, null)), tok("A", chain("Old", null))];
  const now = [tok("A", chain("New", null)), tok("B", chain("Auth1", null))];
  const r = authorityDrift(before, now);
  assert.equal(r.findings[0].severity, "critical");
  assert.equal(r.findings[0].mint, "B");
  assert.equal(r.findings[1].mint, "A");
  assert.deepEqual(authorityDrift(before, now), r);
});

test("drift index caps at 100", () => {
  const before = ["A", "B", "C"].map((m) => tok(m, chain(null, null)));
  const now = ["A", "B", "C"].map((m) => tok(m, chain("X", "Y")));
  assert.equal(authorityDrift(before, now).driftIndex, 100);
});

test("memo lines state checked, unknown, index, verdict and findings", () => {
  const r = authorityDrift([tok("A", chain(null, null))], [tok("A", chain("Auth1", null))]);
  const text = driftMemoLines(r).join("\n");
  assert.match(text, /Checked 1 token/);
  assert.match(text, /Drift index 40\/100/);
  assert.match(text, /\[critical\] A:/);
});

test("empty inputs are honest, not clean", () => {
  const r = authorityDrift([], []);
  assert.equal(r.checkedCount, 0);
  assert.match(r.verdict, /drift unknown/);
});
