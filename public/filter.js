"use strict";

// Pure token filtering and sorting for the audit result list. Loaded in the browser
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

  var SORT_KEYS = ["risk", "value", "score", "coverage"];

  // Sort a copy of the ranked list. "risk" keeps the audit rank order.
  // Missing figures sort last and are never treated as zero, so an
  // unpriced or unscored token stays visible instead of looking cheap
  // or safe. Ties keep audit rank order, then mint, so the result is
  // deterministic for the same audit.
  function sortTokens(tokens, key) {
    var list = Array.isArray(tokens) ? tokens.slice() : [];
    if (SORT_KEYS.indexOf(key) === -1 || key === "risk") return list;
    var field = key === "value" ? "valueUsd" : key === "score" ? "score" : "coveragePercent";
    var ascending = key === "coverage";
    return list
      .map(function (token, index) { return { token: token, index: index }; })
      .sort(function (a, b) {
        var av = a.token ? a.token[field] : null;
        var bv = b.token ? b.token[field] : null;
        var aMissing = typeof av !== "number" || !isFinite(av);
        var bMissing = typeof bv !== "number" || !isFinite(bv);
        if (aMissing && bMissing) return a.index - b.index;
        if (aMissing) return 1;
        if (bMissing) return -1;
        if (av !== bv) return ascending ? av - bv : bv - av;
        if (a.index !== b.index) return a.index - b.index;
        var am = a.token && a.token.mint ? String(a.token.mint) : "";
        var bm = b.token && b.token.mint ? String(b.token.mint) : "";
        return am < bm ? -1 : am > bm ? 1 : 0;
      })
      .map(function (entry) { return entry.token; });
  }

  root.TokenFilter = {
    BANDS: BANDS,
    SORT_KEYS: SORT_KEYS,
    filterTokens: filterTokens,
    sortTokens: sortTokens,
  };
})(typeof window !== "undefined" ? window : globalThis);
