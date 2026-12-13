import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

// Load the exact browser file, the same way tests/freshness.test.js does.
const source = readFileSync(new URL("../public/buildstamp.js", import.meta.url), "utf8");
const sandbox = {};
vm.runInNewContext(source, sandbox);
const { describeBuildStamp } = sandbox.BuildStamp;

// Expected labels below are derived by hand from the build-stamp
// contract: a current build names its commit and feature count with
// holder cliff present, a build without holder cliff is called older,
// and a server with no stamp at all is never dressed up as current.

test("a current build names commit, feature count, and holder cliff", () => {
  const stamp = describeBuildStamp({
    commit: "dd55c9a",
    features: ["risk-score", "holder-cliff", "build-stamp"],
  });
  assert.equal(stamp.current, true);
  assert.equal(stamp.label, "Build dd55c9a, 3 features including holder cliff.");
});

test("a build without holder cliff is called older, not current", () => {
  const stamp = describeBuildStamp({
    commit: "abc1234",
    features: ["risk-score", "csv-export"],
  });
  assert.equal(stamp.current, false);
  assert.match(stamp.label, /without holder cliff/);
  assert.match(stamp.label, /older build/);
});

test("no feature list means no stamp, and the banner says so", () => {
  for (const health of [null, undefined, {}, { features: [] }, { features: "holder-cliff" }]) {
    const stamp = describeBuildStamp(health);
    assert.equal(stamp.current, false);
    assert.match(stamp.label, /does not report a build stamp/);
  }
});

test("a missing commit is reported, never invented", () => {
  const stamp = describeBuildStamp({ commit: null, features: ["holder-cliff"] });
  assert.equal(stamp.current, true);
  assert.equal(
    stamp.label,
    "Build stamp present, commit not reported, 1 feature including holder cliff.",
  );
});

test("non-string feature entries do not inflate the count", () => {
  const stamp = describeBuildStamp({
    commit: "dd55c9a",
    features: ["holder-cliff", 42, null, ""],
  });
  assert.equal(stamp.label, "Build dd55c9a, 1 feature including holder cliff.");
});
