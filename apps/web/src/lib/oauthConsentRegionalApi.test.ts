import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { allowedRegionalApiOrigins, normalizeRegionalApiBase } from "./oauthConsentRegionalApi.js";

describe("oauthConsentRegionalApi", () => {
  it("rejects a non-allowlisted regionalApiBase", () => {
    assert.equal(normalizeRegionalApiBase("https://evil.example"), null);
  });

  it("accepts an allowlisted dev regional base", () => {
    const allowed = [...allowedRegionalApiOrigins()].find((origin) => origin.includes("dev-eu"));
    assert.ok(allowed);
    assert.equal(normalizeRegionalApiBase(`${allowed}/`), allowed);
    assert.equal(normalizeRegionalApiBase(`${allowed}/api/v1`), allowed);
  });
});