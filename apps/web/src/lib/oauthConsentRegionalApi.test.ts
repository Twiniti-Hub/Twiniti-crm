import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  allowedRegionalApiOrigins,
  normalizeRegionalApiBase,
  type RegionalApiAllowlistConfig
} from "./oauthConsentRegionalApi.js";

const devAllowlist: RegionalApiAllowlistConfig = {
  includeDevOrigins: true,
  regionalAppUrls: [undefined, undefined, undefined]
};

const prodStyleAllowlist: RegionalApiAllowlistConfig = {
  includeDevOrigins: false,
  regionalAppUrls: [
    "https://us.loop.example",
    "https://eu.loop.example",
    "https://uk.loop.example"
  ]
};

describe("oauthConsentRegionalApi", () => {
  it("rejects a non-allowlisted regionalApiBase", () => {
    assert.equal(normalizeRegionalApiBase("https://evil.example", prodStyleAllowlist), null);
  });

  it("accepts an allowlisted dev regional base when dev origins are enabled", () => {
    const allowed = [...allowedRegionalApiOrigins(devAllowlist)].find((origin) =>
      origin.includes("dev-eu")
    );
    assert.ok(allowed);
    assert.equal(normalizeRegionalApiBase(`${allowed}/`, devAllowlist), allowed);
    assert.equal(normalizeRegionalApiBase(`${allowed}/api/v1`, devAllowlist), allowed);
  });

  it("accepts prod-style VITE regional origins and refuses dev onrender in production mode", () => {
    assert.equal(
      normalizeRegionalApiBase("https://eu.loop.example/v1", prodStyleAllowlist),
      "https://eu.loop.example"
    );
    assert.equal(
      normalizeRegionalApiBase("https://twiniti-crm-dev-eu.onrender.com/", prodStyleAllowlist),
      null
    );
    assert.equal(
      normalizeRegionalApiBase("https://twiniti-crm-dev-us.onrender.com/", prodStyleAllowlist),
      null
    );
  });
});