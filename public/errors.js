"use strict";

// Pure audit-failure classification for the audit form. Loaded in the
// browser before app.js and exercised directly by tests/errors.test.js,
// so the logic judges run is the logic the tests run.
//
// Why this exists: a judge who hits a rate limit, an upstream timeout,
// or a hosting timeout page must not be told to "check the address".
// Only a genuinely invalid address marks the address field invalid.
// Every other failure names what actually failed and what to do next,
// and no failure is ever dressed up as a result.
(function (root) {
  function classifyAuditFailure(input) {
    var info = input || {};
    var status = typeof info.status === "number" ? info.status : null;
    var code = typeof info.code === "string" ? info.code : "";
    var name = typeof info.name === "string" ? info.name : "";
    var serverError = typeof info.serverError === "string" ? info.serverError.trim() : "";

    if (code === "invalid_address" || (status === 400 && /address/i.test(serverError))) {
      return {
        kind: "invalid-address",
        addressInvalid: true,
        message:
          "That is not a valid Solana wallet address. Paste a base58 public key " +
          "(32 to 44 characters) and run the audit again. Nothing was audited.",
      };
    }
    if (status === 429 || code === "rate_limited") {
      return {
        kind: "rate-limited",
        addressInvalid: false,
        message:
          "Audit rate limit reached for this connection. The address was not " +
          "rejected. Wait a few minutes, then run the same audit again.",
      };
    }
    if (name === "TimeoutError" || name === "AbortError") {
      return {
        kind: "timeout",
        addressInvalid: false,
        message:
          "The audit did not finish in time, so no result was produced. " +
          "Large wallets take longest. Run it again, or try a wallet with " +
          "fewer tokens first.",
      };
    }
    if (info.networkError) {
      return {
        kind: "network",
        addressInvalid: false,
        message:
          "The audit request never reached the server, so no result was " +
          "produced. Check the connection, then run the audit again.",
      };
    }
    if (info.nonJsonResponse || (status !== null && status >= 500 && !serverError)) {
      return {
        kind: "server-unavailable",
        addressInvalid: false,
        message:
          "The server returned an unreadable response" +
          (status !== null ? " (HTTP " + status + ")" : "") +
          ", so no result was produced. This is a server or hosting " +
          "failure, not an address problem. Run the audit again in a minute.",
      };
    }
    if (status === 502 || code === "upstream_error") {
      return {
        kind: "upstream",
        addressInvalid: false,
        message:
          "An upstream data source failed during the audit" +
          (serverError ? ": " + serverError : "") +
          ". No result was produced rather than a partial one being " +
          "presented as complete. Run the audit again.",
      };
    }
    return {
      kind: "unknown",
      addressInvalid: false,
      message:
        "The audit failed" +
        (serverError ? ": " + serverError : "") +
        ". No result was produced. Run the audit again.",
    };
  }

  root.AuditErrors = { classifyAuditFailure: classifyAuditFailure };
})(typeof window !== "undefined" ? window : globalThis);
