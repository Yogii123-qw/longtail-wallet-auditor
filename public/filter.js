"use strict";

// Pure token filtering for the audit result list. Loaded in the browser
// before app.js and exercised directly by tests/filter.test.js, so the
// logic judges run is the logic the tests run.
(function (root) {
  var BANDS = ["Lower", "Moderate", "High", "Severe", "Not scored"];

  function filterTokens(tokens, options) {
    var list = Array.isArray(tokens) ? tokens : [];
    var band = options && options.band ? String(options.band) : "All";
    var query = options && options.query ? String(options.query).trim().toLowerCase() : "";
    if (band !== "All" && BANDS.indexOf(band) === -1) return [];
    return list.filter(function (token) {
      if (!token) return false;
      if (band !== "All" && token.band !== band) return false;
      if (!query) return true;
      var haystack = [token.symbol, token.name, token.mint]
        .filter(function (value) { return value !== null && value !== undefined; })
        .join(" ")
        .toLowerCase();
      return haystack.indexOf(query) !== -1;
    });
  }

  root.TokenFilter = { BANDS: BANDS, filterTokens: filterTokens };
})(typeof window !== "undefined" ? window : globalThis);
