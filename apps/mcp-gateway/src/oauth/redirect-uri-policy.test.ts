import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { validateRedirectUris } from "./redirect-uri-policy.js";

describe("validateRedirectUris", () => {
  it("allows the Cursor desktop MCP OAuth callback URI", () => {
    assert.equal(
      validateRedirectUris(["cursor://anysphere.cursor-mcp/oauth/callback"]),
      null
    );
  });
});