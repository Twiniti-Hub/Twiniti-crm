import assert from "node:assert/strict";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { after, before, describe, it } from "node:test";
import Fastify from "fastify";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { MCP_OAUTH_SCOPES_SUPPORTED } from "@twiniti/contracts";
import { loadGatewayEnv } from "./env.js";
import { protectedResourceMetadata } from "./oauth/metadata.js";
import { registerOAuthRoutes } from "./oauth/register-routes.js";
import { resetGatewaySigningKeyCacheForTests } from "./oauth/keys.js";
import { buildRequestContext } from "./request-context.js";
import { wwwAuthenticateBearer } from "./oauth/challenge.js";

const issuer = "https://loop-mcp.test";
const resource = issuer;

async function buildTestEnv(loopUrl: string) {
  resetGatewaySigningKeyCacheForTests();
  const { privateKey, publicKey } = await generateKeyPair("ES256", { extractable: true });
  const jwk = await exportJWK(privateKey);
  return {
    env: loadGatewayEnv({
      LOOP_MCP_URL_US: loopUrl,
      LOOP_MCP_URL_EU: loopUrl,
      LOOP_MCP_URL_UK: loopUrl,
      MCP_GATEWAY_INTERNAL_SECRET: "test-internal-secret-16",
      MCP_GATEWAY_BEARER_TOKEN: "gateway-test-token-16chars",
      MCP_OAUTH_ISSUER: issuer,
      MCP_OAUTH_RESOURCE: resource,
      MCP_OAUTH_CONSENT_URL: "https://loop.test/oauth/consent",
      MCP_OAUTH_SIGNING_PRIVATE_JWK: JSON.stringify({ ...jwk, alg: "ES256" })
    }),
    privateKey,
    publicKey
  };
}

describe("gateway oauth", () => {
  it("PRM resource matches canonical identifier and lists write scopes", () => {
    const env = loadGatewayEnv({
      LOOP_MCP_URL_US: "http://127.0.0.1:1/mcp",
      LOOP_MCP_URL_EU: "http://127.0.0.1:1/mcp",
      LOOP_MCP_URL_UK: "http://127.0.0.1:1/mcp",
      MCP_OAUTH_ISSUER: issuer,
      MCP_OAUTH_RESOURCE: resource
    });
    const prm = protectedResourceMetadata(env);
    assert.equal(prm.resource, resource);
    assert.equal(prm.authorization_servers[0], issuer);
    assert.ok(prm.scopes_supported.includes("contacts:update"));
    assert.equal(MCP_OAUTH_SCOPES_SUPPORTED.length, prm.scopes_supported.length);
  });

  it("401 challenge carries resource_metadata and scopes", () => {
    const env = loadGatewayEnv({
      LOOP_MCP_URL_US: "http://127.0.0.1:1/mcp",
      LOOP_MCP_URL_EU: "http://127.0.0.1:1/mcp",
      LOOP_MCP_URL_UK: "http://127.0.0.1:1/mcp",
      MCP_OAUTH_ISSUER: issuer,
      MCP_OAUTH_RESOURCE: resource
    });
    const header = wwwAuthenticateBearer(env);
    assert.match(header, /resource_metadata="https:\/\/loop-mcp\.test\/\.well-known\/oauth-protected-resource"/);
    assert.match(header, /contacts:update/);
  });

  it("rejects wrong audience and issuer on access tokens", async () => {
    const { env, privateKey } = await buildTestEnv("http://127.0.0.1:1/mcp");
    const wrongAud = await new SignJWT({ sub: "grant", region: "us", scope: "contacts:read" })
      .setProtectedHeader({ alg: "ES256" })
      .setIssuer(issuer)
      .setAudience("https://evil.example")
      .setExpirationTime("5m")
      .sign(privateKey);
  const wrongIss = await new SignJWT({ sub: "grant", region: "us", scope: "contacts:read" })
      .setProtectedHeader({ alg: "ES256" })
      .setIssuer("https://evil.example")
      .setAudience(resource)
      .setExpirationTime("5m")
      .sign(privateKey);
    const badAud = await buildRequestContext({ headers: { authorization: `Bearer ${wrongAud}` } } as never, env);
    assert.ok("error" in badAud);
    const badIss = await buildRequestContext({ headers: { authorization: `Bearer ${wrongIss}` } } as never, env);
    assert.ok("error" in badIss);
  });

  it("PKCE plain method is rejected at authorize", async () => {
    const { env } = await buildTestEnv("http://127.0.0.1:1/mcp");
    const app = Fastify();
    registerOAuthRoutes(app, env);
    await app.ready();
    const registered = await app.inject({
      method: "POST",
      url: "/register",
      payload: { redirect_uris: ["https://chatgpt.com/callback"] }
    });
    const clientId = (JSON.parse(registered.body) as { client_id: string }).client_id;
    const res = await app.inject({
      method: "GET",
      url: `/authorize?response_type=code&client_id=${encodeURIComponent(clientId)}&redirect_uri=${encodeURIComponent("https://chatgpt.com/callback")}&code_challenge=abc&code_challenge_method=plain&resource=${encodeURIComponent(resource)}`
    });
    assert.ok([302, 400].includes(res.statusCode));
    const target = res.statusCode === 302 ? res.headers.location ?? "" : registered.body;
    assert.match(String(target), /invalid_request|PKCE/i);
    await app.close();
  });

  it("DCR rejects disallowed redirect hosts", async () => {
    const { env } = await buildTestEnv("http://127.0.0.1:1/mcp");
    const app = Fastify();
    registerOAuthRoutes(app, env);
    await app.ready();
    const res = await app.inject({
      method: "POST",
      url: "/register",
      payload: { redirect_uris: ["https://evil.example/cb"] }
    });
    assert.equal(res.statusCode, 400);
    await app.close();
  });

  it("ignores spoofed region header for oauth tokens", async () => {
    const { env, privateKey } = await buildTestEnv("http://127.0.0.1:1/mcp");
    const token = await new SignJWT({ sub: "00000000-0000-0000-0000-000000000099", region: "us", scope: "contacts:read" })
      .setProtectedHeader({ alg: "ES256" })
      .setIssuer(issuer)
      .setAudience(resource)
      .setExpirationTime("5m")
      .sign(privateKey);
    const built = await buildRequestContext({
      headers: {
        authorization: `Bearer ${token}`,
        "x-twiniti-region": "eu"
      }
    } as never, env);
    assert.ok(!("error" in built));
    assert.equal(built.context.region, "us");
  });
});

describe("legacy path still works", () => {
  let internalHits = 0;
  let loopServer: ReturnType<typeof createServer>;
  let loopUrl = "";

  before(async () => {
    loopServer = createServer((request, response) => {
      if (request.url?.includes("agent-credential-lookup")) {
        internalHits += 1;
        response.writeHead(204);
        response.end();
        return;
      }
      response.writeHead(404);
      response.end();
    });
    await new Promise<void>((resolve) => loopServer.listen(0, "127.0.0.1", resolve));
    const port = (loopServer.address() as { port: number }).port;
    loopUrl = `http://127.0.0.1:${port}`;
  });

  after(async () => {
    await new Promise<void>((resolve, reject) => loopServer.close((error) => (error ? reject(error) : resolve())));
  });

  it("resolves region from agent token lookup", async () => {
    const env = loadGatewayEnv({
      LOOP_MCP_URL_US: `${loopUrl}/mcp`,
      LOOP_MCP_URL_EU: `${loopUrl}/mcp`,
      LOOP_MCP_URL_UK: `${loopUrl}/mcp`,
      MCP_GATEWAY_INTERNAL_SECRET: "test-internal-secret-16",
      MCP_GATEWAY_BEARER_TOKEN: "gateway-test-token-16chars",
      MCP_OAUTH_ISSUER: issuer,
      MCP_OAUTH_RESOURCE: resource
    });
    const built = await buildRequestContext({
      headers: {
        authorization: "Bearer gateway-test-token-16chars",
        "x-twiniti-backend-loop": "Bearer twiniti_agent_testcredentialvalue"
      }
    } as never, env);
    assert.ok(!("error" in built));
    assert.equal(built.context.authMode, "legacy");
    assert.ok(internalHits >= 1);
  });
});