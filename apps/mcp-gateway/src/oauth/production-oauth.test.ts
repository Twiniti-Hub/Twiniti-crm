import assert from "node:assert/strict";
import { describe, it, afterEach } from "node:test";
import { exportJWK, generateKeyPair } from "jose";
import { loadGatewayEnv } from "../env.js";
import { assertGatewayProductionOAuthReady } from "./production-oauth.js";
import { resetGatewaySigningKeyCacheForTests } from "./keys.js";

const loopUrls = {
  LOOP_MCP_URL_US: "http://127.0.0.1:1/mcp",
  LOOP_MCP_URL_EU: "http://127.0.0.1:2/mcp",
  LOOP_MCP_URL_UK: "http://127.0.0.1:3/mcp",
  MCP_GATEWAY_BEARER_TOKEN: "gateway-test-token-16chars",
  MCP_GATEWAY_INTERNAL_SECRET: "test-internal-secret-16"
};

afterEach(() => {
  resetGatewaySigningKeyCacheForTests();
});

describe("assertGatewayProductionOAuthReady", () => {
  it("validates the configured private signing JWK and KID", async () => {
    const { privateKey, publicKey } = await generateKeyPair("ES256", { extractable: true });
    const privateJwk = { ...(await exportJWK(privateKey)), alg: "ES256", kid: "kid-live" };
    const env = loadGatewayEnv({
      ...loopUrls,
      DEPLOYMENT_ENV: "production",
      MCP_OAUTH_SIGNING_PRIVATE_JWK: JSON.stringify(privateJwk),
      MCP_OAUTH_SIGNING_KID: "kid-live",
      MCP_OAUTH_ISSUER: "https://mcp.twiniti.test",
      MCP_OAUTH_RESOURCE: "https://mcp.twiniti.test/mcp",
      MCP_OAUTH_CONSENT_URL: "https://loop.twiniti.ai/oauth/consent"
    });
    await assertGatewayProductionOAuthReady(env);

    resetGatewaySigningKeyCacheForTests();
    const publicOnly = { ...(await exportJWK(publicKey)), alg: "ES256", kid: "kid-live" };
    const badEnv = loadGatewayEnv({
      ...loopUrls,
      DEPLOYMENT_ENV: "production",
      MCP_OAUTH_SIGNING_PRIVATE_JWK: JSON.stringify(publicOnly),
      MCP_OAUTH_SIGNING_KID: "kid-live",
      MCP_OAUTH_ISSUER: "https://mcp.twiniti.test",
      MCP_OAUTH_RESOURCE: "https://mcp.twiniti.test/mcp",
      MCP_OAUTH_CONSENT_URL: "https://loop.twiniti.ai/oauth/consent"
    });
    await assert.rejects(() => assertGatewayProductionOAuthReady(badEnv), /private signing JWK/);

    resetGatewaySigningKeyCacheForTests();
    const kidMismatchJwk = { ...(await exportJWK(privateKey)), alg: "ES256", kid: "kid-in-jwk" };
    const kidMismatchEnv = loadGatewayEnv({
      ...loopUrls,
      DEPLOYMENT_ENV: "production",
      MCP_OAUTH_SIGNING_PRIVATE_JWK: JSON.stringify(kidMismatchJwk),
      MCP_OAUTH_SIGNING_KID: "kid-from-env",
      MCP_OAUTH_ISSUER: "https://mcp.twiniti.test",
      MCP_OAUTH_RESOURCE: "https://mcp.twiniti.test/mcp",
      MCP_OAUTH_CONSENT_URL: "https://loop.twiniti.ai/oauth/consent"
    });
    await assert.rejects(() => assertGatewayProductionOAuthReady(kidMismatchEnv), /JWK kid property/);
  });
});