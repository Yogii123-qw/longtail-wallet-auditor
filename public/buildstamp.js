"use strict";

// Pure build-stamp wording for the audit page banner. Loaded in the
// browser before app.js and exercised directly by
// tests/buildstamp.test.js, so the logic judges run is the logic the
// tests run.
//
// Why this exists: /api/health already reports the deployed commit and
// feature list, but the page banner never showed them. A judge looking
// at a stale deployment had no on-page way to tell it apart from the
// current build without opening the health JSON by hand. The banner
// now names the build it is actually running, and a server that does
// not report a stamp is called out as possibly an older build instead
// of being dressed up as current.
(function (root) {
  function describeBuildStamp(health) {
    var features =
      health && Array.isArray(health.features)
        ? health.features.filter(function (f) { return typeof f === "string" && f; })
        : null;
    var commit =
      health && typeof health.commit === "string" && health.commit.trim()
        ? health.commit.trim().slice(0, 12)
        : null;

    if (!features || features.length === 0) {
      return {
        current: false,
        label:
          "This server does not report a build stamp, so it may be an " +
          "older build than the repository. Check /api/health for the " +
          "commit and feature list before judging the panels below.",
      };
    }

    var hasHolderCliff = features.indexOf("holder-cliff") !== -1;
    var featureText =
      features.length + (features.length === 1 ? " feature" : " features") +
      (hasHolderCliff ? " including holder cliff" : ", without holder cliff");
    var buildText = commit ? "Build " + commit : "Build stamp present, commit not reported";

    if (!hasHolderCliff) {
      return {
        current: false,
        label:
          buildText + ", " + featureText + ". This is an older build " +
          "than the repository, so newer panels may be missing here.",
      };
    }
    return {
      current: true,
      label: buildText + ", " + featureText + ".",
    };
  }

  root.BuildStamp = { describeBuildStamp: describeBuildStamp };
})(typeof window !== "undefined" ? window : globalThis);
