import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { validateRedirectUris } from "./redirect-uri-policy.js";

describe("validateRedirectUris", () => {
  it("allows the documented Cursor MCP OAuth redirect URIs", () => {
    assert.equal(validateRedirectUris(["https://www.cursor.com/agents/mcp/oauth/callback"]), null);
    assert.equal(validateRedirectUris(["http://localhost:8787/callback"]), null);
  });

  it("rejects the legacy cursor:// desktop callback URI", () => {
    assert.match(
      validateRedirectUris(["cursor://anysphere.cursor-mcp/oauth/callback"]) ?? "",
      /redirect_uri not allowed/
    );
  });
});