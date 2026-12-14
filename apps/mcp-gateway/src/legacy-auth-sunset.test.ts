import assert from "node:assert/strict";
import { describe, it, afterEach } from "node:test";
import { loadGatewayEnv } from "./env.js";
import { initLegacyAuthSunset, legacyDeprecationHeaders, resetLegacyAuthSunsetForTests } from "./legacy-auth-sunset.js";

const loopUrls = {
  LOOP_MCP_URL_US: "http://127.0.0.1:1/mcp",
  LOOP_MCP_URL_EU: "http://127.0.0.1:2/mcp",
  LOOP_MCP_URL_UK: "http://127.0.0.1:3/mcp"
};

afterEach(() => {
  resetLegacyAuthSunsetForTests();
});

describe("initLegacyAuthSunset", () => {
  it("logs a warning for an invalid MCP_LEGACY_AUTH_SUNSET value", () => {
    const warnings: string[] = [];
    const env = loadGatewayEnv({ ...loopUrls, MCP_LEGACY_AUTH_SUNSET: "not-a-date" });
    initLegacyAuthSunset(env, (message) => warnings.push(message));
    assert.equal(warnings.length, 1);
    assert.match(warnings[0]!, /not a valid ISO 8601/);
    assert.equal(legacyDeprecationHeaders().Sunset, undefined);
  });

  it("logs a warning when MCP_LEGACY_AUTH_SUNSET is in the past", () => {
    const warnings: string[] = [];
    const env = loadGatewayEnv({ ...loopUrls, MCP_LEGACY_AUTH_SUNSET: "2000-01-01T00:00:00.000Z" });
    initLegacyAuthSunset(env, (message) => warnings.push(message));
    assert.equal(warnings.length, 1);
    assert.match(warnings[0]!, /not in the future/);
    assert.equal(legacyDeprecationHeaders().Sunset, undefined);
  });
});