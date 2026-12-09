import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { exportJWK, generateKeyPair } from "jose";
import { loadGatewayEnv } from "./env.js";

const loopUrls = {
  LOOP_MCP_URL_US: "http://127.0.0.1:1/mcp",
  LOOP_MCP_URL_EU: "http://127.0.0.1:2/mcp",
  LOOP_MCP_URL_UK: "http://127.0.0.1:3/mcp",
  MCP_GATEWAY_BEARER_TOKEN: "gateway-test-token-16chars",
  MCP_GATEWAY_INTERNAL_SECRET: "test-internal-secret-16"
};

describe("loadGatewayEnv production OAuth requirements", () => {
  it("fails startup when signing material or issuer is missing", async () => {
    const { privateKey } = await generateKeyPair("ES256", { extractable: true });
    const jwk = JSON.stringify(await exportJWK(privateKey));
    assert.throws(
      () =>
        loadGatewayEnv({
          ...loopUrls,
          DEPLOYMENT_ENV: "production"
        }),
      /MCP_OAUTH_SIGNING_PRIVATE_JWK/
    );
    assert.throws(
      () =>
        loadGatewayEnv({
          ...loopUrls,
          DEPLOYMENT_ENV: "production",
          MCP_OAUTH_SIGNING_PRIVATE_JWK: jwk,
          MCP_OAUTH_SIGNING_KID: "kid-1",
          MCP_OAUTH_ISSUER: "https://mcp.twiniti.test"
        }),
      /MCP_OAUTH_RESOURCE/
    );
    assert.throws(
      () =>
        loadGatewayEnv({
          ...loopUrls,
          DEPLOYMENT_ENV: "production",
          MCP_OAUTH_SIGNING_PRIVATE_JWK: jwk,
          MCP_OAUTH_SIGNING_KID: "kid-1",
          MCP_OAUTH_ISSUER: "http://127.0.0.1:10000",
          MCP_OAUTH_RESOURCE: "https://mcp.twiniti.test/mcp",
          MCP_OAUTH_CONSENT_URL: "https://loop.twiniti.ai/oauth/consent"
        }),
      /loopback/
    );
    const env = loadGatewayEnv({
      ...loopUrls,
      DEPLOYMENT_ENV: "production",
      MCP_OAUTH_SIGNING_PRIVATE_JWK: jwk,
      MCP_OAUTH_SIGNING_KID: "kid-1",
      MCP_OAUTH_ISSUER: "https://mcp.twiniti.test",
      MCP_OAUTH_RESOURCE: "https://mcp.twiniti.test/mcp",
      MCP_OAUTH_CONSENT_URL: "https://loop.twiniti.ai/oauth/consent"
    });
    assert.equal(env.MCP_OAUTH_ISSUER, "https://mcp.twiniti.test");
  });
});