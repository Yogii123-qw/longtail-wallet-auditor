"use strict";

// Pure result-freshness wording for the audit page. Loaded in the
// browser before app.js and exercised directly by
// tests/freshness.test.js, so the logic judges run is the logic the
// tests run.
//
// Why this exists: a failed re-audit keeps the previous result on
// screen. Without the wallet and age named beside that failure, a
// judge can read the old table as the answer for the address just
// submitted, or as current data long after it was fetched. The stale
// threshold matches the 15 minute freshness window the groundedness
// check already applies to evidence records.
(function (root) {
  var STALE_AFTER_MS = 15 * 60 * 1000;

  function describeResultAge(finishedAt, nowMs) {
    var finishedMs = Date.parse(String(finishedAt || ""));
    var now = typeof nowMs === "number" ? nowMs : Date.now();
    if (!Number.isFinite(finishedMs) || finishedMs > now) {
      return {
        ageMinutes: null,
        stale: true,
        label: "its age could not be verified, so treat it as stale",
      };
    }
    var ageMs = now - finishedMs;
    var ageMinutes = Math.floor(ageMs / 60000);
    var stale = ageMs >= STALE_AFTER_MS;
    var label;
    if (ageMinutes < 1) {
      label = "less than a minute old";
    } else if (ageMinutes === 1) {
      label = "1 minute old";
    } else if (ageMinutes < 60) {
      label = ageMinutes + " minutes old";
    } else {
      var hours = Math.floor(ageMinutes / 60);
      var minutes = ageMinutes % 60;
      label =
        hours + (hours === 1 ? " hour" : " hours") +
        (minutes ? " " + minutes + (minutes === 1 ? " minute" : " minutes") : "") +
        " old";
    }
    if (stale) label += ", past the 15 minute freshness window, so treat it as stale";
    return { ageMinutes: ageMinutes, stale: stale, label: label };
  }

  function describePreviousResult(previous, attemptedAddress, nowMs) {
    if (!previous || !previous.wallet) return "";
    var age = describeResultAge(previous.finishedAt, nowMs);
    var sameWallet =
      typeof attemptedAddress === "string" &&
      attemptedAddress.trim() === String(previous.wallet);
    return (
      "The result below is unchanged: it is for wallet " + previous.wallet +
      ", finished " + (previous.finishedAt || "at an unknown time") + " UTC, " +
      age.label + "." +
      (sameWallet
        ? " It is the earlier audit of this same wallet, not a new one."
        : " It is not a result for the address just submitted.")
    );
  }

  root.ResultFreshness = {
    STALE_AFTER_MS: STALE_AFTER_MS,
    describeResultAge: describeResultAge,
    describePreviousResult: describePreviousResult,
  };
})(typeof window !== "undefined" ? window : globalThis);
