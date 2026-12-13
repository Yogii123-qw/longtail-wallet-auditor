import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

// Load the exact browser file, the same way tests/errors.test.js does.
const source = readFileSync(new URL("../public/freshness.js", import.meta.url), "utf8");
const sandbox = {};
vm.runInNewContext(source, sandbox);
const { describeResultAge, describePreviousResult } = sandbox.ResultFreshness;

// Expected ages below are derived by hand from the freshness contract:
// under a minute, whole minutes, hours plus minutes, stale at exactly
// 15 minutes (the groundedness evidence window), and an unverifiable
// or future timestamp is never presented as fresh.
const FINISHED = "2026-12-13T09:00:00.000Z";
const T0 = Date.parse(FINISHED);

test("a just finished audit is fresh and says so in plain words", () => {
  const age = describeResultAge(FINISHED, T0 + 30_000);
  assert.equal(age.ageMinutes, 0);
  assert.equal(age.stale, false);
  assert.equal(age.label, "less than a minute old");
});

test("whole minutes are counted down, not rounded up", () => {
  assert.equal(describeResultAge(FINISHED, T0 + 89_000).label, "1 minute old");
  const age = describeResultAge(FINISHED, T0 + 14 * 60_000 + 59_000);
  assert.equal(age.ageMinutes, 14);
  assert.equal(age.stale, false);
});

test("stale starts at exactly the 15 minute freshness window", () => {
  const age = describeResultAge(FINISHED, T0 + 15 * 60_000);
  assert.equal(age.stale, true);
  assert.match(age.label, /15 minutes old, past the 15 minute freshness window/);
});

test("hours and minutes are both named for an old result", () => {
  const age = describeResultAge(FINISHED, T0 + (2 * 60 + 5) * 60_000);
  assert.equal(age.ageMinutes, 125);
  assert.equal(age.label.startsWith("2 hours 5 minutes old"), true);
  assert.equal(age.stale, true);
});

test("missing, garbled, and future timestamps are never called fresh", () => {
  for (const finishedAt of [null, undefined, "", "not a date"]) {
    const age = describeResultAge(finishedAt, T0);
    assert.equal(age.ageMinutes, null);
    assert.equal(age.stale, true);
    assert.match(age.label, /treat it as stale/);
  }
  const future = describeResultAge(FINISHED, T0 - 60_000);
  assert.equal(future.stale, true);
  assert.match(future.label, /could not be verified/);
});

test("a kept result for another wallet is never dressed as the new answer", () => {
  const text = describePreviousResult(
    { wallet: "WalletA1111111111111111111111111111111111", finishedAt: FINISHED },
    "WalletB2222222222222222222222222222222222",
    T0 + 20 * 60_000,
  );
  assert.match(text, /unchanged: it is for wallet WalletA/);
  assert.match(text, /20 minutes old/);
  assert.match(text, /not a result for the address just submitted/);
});

test("a kept result for the same wallet says it is the earlier audit", () => {
  const wallet = "WalletA1111111111111111111111111111111111";
  const text = describePreviousResult(
    { wallet, finishedAt: FINISHED },
    "  " + wallet + "  ",
    T0 + 2 * 60_000,
  );
  assert.match(text, /earlier audit of this same wallet, not a new one/);
  assert.doesNotMatch(text, /not a result for the address/);
});

test("no previous result produces no freshness claim at all", () => {
  assert.equal(describePreviousResult(null, "WalletB", T0), "");
  assert.equal(describePreviousResult({}, "WalletB", T0), "");
});
