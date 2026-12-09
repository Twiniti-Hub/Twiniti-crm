import assert from "node:assert/strict";
import { createServer } from "node:http";
import { after, before, describe, it } from "node:test";
import Fastify from "fastify";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { hashAgentCredential } from "./agent-credential-hash.js";
import { loadGatewayEnv, type GatewayEnv } from "./env.js";
import { initLegacyAuthSunset, resetLegacyAuthSunsetForTests } from "./legacy-auth-sunset.js";
import { registerMcpRoute } from "./mcp-route.js";
import { clearRegionLookupCache } from "./region-resolver.js";
import { resetGatewaySigningKeyCacheForTests } from "./oauth/keys.js";

const internalSecret = "test-internal-secret-16";
const gatewayBearer = "gateway-test-token-16chars";
const agentToken = "twiniti_agent_bbbbbbbbbbbbbbbbbbbbbbbb";
const credentialHash = hashAgentCredential(agentToken);
const futureIso = "2099-12-31T23:59:59.000Z";
const futureSunsetHttp = new Date(futureIso).toUTCString();

function createRegionalServer() {
  return createServer(async (request, response) => {
    const url = request.url?.split("?")[0];
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(Buffer.from(chunk));
    const parsedBody = chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : {};

    if (url === "/internal/mcp-gateway/agent-credential-lookup") {
      if (request.headers.authorization !== `Bearer ${internalSecret}`) {
        response.writeHead(401);
        response.end();
        return;
      }
      if (parsedBody.credentialHash === credentialHash) {
        response.writeHead(204);
        response.end();
        return;
      }
      response.writeHead(404);
      response.end();
      return;
    }

    if (url !== "/mcp") {
      response.writeHead(404);
      response.end();
      return;
    }

    const body = parsedBody as { method: string; id: number };
    response.writeHead(200, { "content-type": "application/json" });
    response.end(JSON.stringify({ jsonrpc: "2.0", id: body.id, result: { tools: [] } }));
  });
}

let regionalServer: ReturnType<typeof createServer>;
let loopUrl = "";
let privateKey: CryptoKey;
let oauthEnv: GatewayEnv;

after(async () => {
  await new Promise<void>((resolve, reject) => regionalServer.close((error) => (error ? reject(error) : resolve())));
});

async function startGateway(
  envOverrides: Record<string, string | undefined>
): Promise<{ baseUrl: string; env: GatewayEnv; warnings: string[]; close: () => Promise<void> }> {
  resetLegacyAuthSunsetForTests();
  resetGatewaySigningKeyCacheForTests();
  clearRegionLookupCache();

  const warnings: string[] = [];
  const env = loadGatewayEnv({
    MCP_GATEWAY_BEARER_TOKEN: gatewayBearer,
    MCP_GATEWAY_INTERNAL_SECRET: internalSecret,
    LOOP_MCP_URL_US: loopUrl,
    LOOP_MCP_URL_EU: loopUrl,
    LOOP_MCP_URL_UK: loopUrl,
    MCP_OAUTH_ISSUER: oauthEnv.MCP_OAUTH_ISSUER,
    MCP_OAUTH_RESOURCE: oauthEnv.MCP_OAUTH_RESOURCE,
    MCP_OAUTH_CONSENT_URL: oauthEnv.MCP_OAUTH_CONSENT_URL,
    MCP_OAUTH_SIGNING_PRIVATE_JWK: oauthEnv.MCP_OAUTH_SIGNING_PRIVATE_JWK,
    MCP_OAUTH_SIGNING_KID: oauthEnv.MCP_OAUTH_SIGNING_KID,
    ...envOverrides
  });
  initLegacyAuthSunset(env, (message) => warnings.push(message));

  const app = Fastify({ logger: false });
  registerMcpRoute(app, env);
  await app.listen({ port: 0, host: "127.0.0.1" });
  const port = (app.server.address() as { port: number }).port;
  return {
    baseUrl: `http://127.0.0.1:${port}/mcp`,
    env,
    warnings,
    close: () => app.close()
  };
}

async function postMcp(baseUrl: string, headers: Record<string, string>) {
  return fetch(baseUrl, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      "mcp-protocol-version": "2025-06-18",
      ...headers
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" })
  });
}

const legacyHeaders = {
  authorization: `Bearer ${gatewayBearer}`,
  "x-twiniti-backend-loop": `Bearer ${agentToken}`
};

before(async () => {
  resetGatewaySigningKeyCacheForTests();
  regionalServer = createRegionalServer();
  await new Promise<void>((resolve) => regionalServer.listen(0, "127.0.0.1", resolve));
  loopUrl = `http://127.0.0.1:${(regionalServer.address() as { port: number }).port}/mcp`;

  const keyPair = await generateKeyPair("ES256", { extractable: true });
  privateKey = keyPair.privateKey;
  const jwk = await exportJWK(privateKey);
  oauthEnv = loadGatewayEnv({
    MCP_GATEWAY_BEARER_TOKEN: gatewayBearer,
    MCP_GATEWAY_INTERNAL_SECRET: internalSecret,
    LOOP_MCP_URL_US: loopUrl,
    LOOP_MCP_URL_EU: loopUrl,
    LOOP_MCP_URL_UK: loopUrl,
    MCP_OAUTH_ISSUER: "https://loop-mcp.test",
    MCP_OAUTH_RESOURCE: "https://loop-mcp.test",
    MCP_OAUTH_CONSENT_URL: "https://loop.test/oauth/consent",
    MCP_OAUTH_SIGNING_PRIVATE_JWK: JSON.stringify({ ...jwk, alg: "ES256", kid: "kid-test" }),
    MCP_OAUTH_SIGNING_KID: "kid-test"
  });
});

describe("legacy MCP deprecation headers on /mcp", () => {
  it("sends Deprecation without Sunset when MCP_LEGACY_AUTH_SUNSET is unset", async () => {
    const gateway = await startGateway({});
    try {
      const response = await postMcp(gateway.baseUrl, legacyHeaders);
      assert.equal(response.status, 200);
      assert.equal(response.headers.get("deprecation"), "true");
      assert.equal(response.headers.get("sunset"), null);
      assert.equal(gateway.warnings.length, 0);
    } finally {
      await gateway.close();
    }
  });

  it("sends Sunset as HTTP-date when MCP_LEGACY_AUTH_SUNSET is a future ISO value", async () => {
    const gateway = await startGateway({ MCP_LEGACY_AUTH_SUNSET: futureIso });
    try {
      const response = await postMcp(gateway.baseUrl, legacyHeaders);
      assert.equal(response.status, 200);
      assert.equal(response.headers.get("deprecation"), "true");
      assert.equal(response.headers.get("sunset"), futureSunsetHttp);
    } finally {
      await gateway.close();
    }
  });

  it("sends no Sunset on the wire when MCP_LEGACY_AUTH_SUNSET is in the past", async () => {
    const gateway = await startGateway({ MCP_LEGACY_AUTH_SUNSET: "2000-01-01T00:00:00.000Z" });
    try {
      assert.equal(gateway.warnings.length, 1);
      const response = await postMcp(gateway.baseUrl, legacyHeaders);
      assert.equal(response.status, 200);
      assert.equal(response.headers.get("deprecation"), "true");
      assert.equal(response.headers.get("sunset"), null);
    } finally {
      await gateway.close();
    }
  });

  it("sends no Sunset on the wire when MCP_LEGACY_AUTH_SUNSET is invalid", async () => {
    const gateway = await startGateway({ MCP_LEGACY_AUTH_SUNSET: "soon" });
    try {
      assert.equal(gateway.warnings.length, 1);
      const response = await postMcp(gateway.baseUrl, legacyHeaders);
      assert.equal(response.status, 200);
      assert.equal(response.headers.get("deprecation"), "true");
      assert.equal(response.headers.get("sunset"), null);
    } finally {
      await gateway.close();
    }
  });

  it("does not send deprecation headers for OAuth bearer requests", async () => {
    const gateway = await startGateway({ MCP_LEGACY_AUTH_SUNSET: futureIso });
    try {
      const accessToken = await new SignJWT({ sub: "grant-1", region: "us", scope: "contacts:read", client_id: "cid" })
        .setProtectedHeader({ alg: "ES256", kid: "kid-test" })
        .setIssuer(gateway.env.MCP_OAUTH_ISSUER)
        .setAudience(gateway.env.MCP_OAUTH_RESOURCE)
        .setExpirationTime("5m")
        .sign(privateKey);

      const response = await postMcp(gateway.baseUrl, { authorization: `Bearer ${accessToken}` });
      assert.equal(response.status, 200);
      assert.equal(response.headers.get("deprecation"), null);
      assert.equal(response.headers.get("sunset"), null);
    } finally {
      await gateway.close();
    }
  });
});