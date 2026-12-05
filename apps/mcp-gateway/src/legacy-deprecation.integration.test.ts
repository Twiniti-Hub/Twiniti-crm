import assert from "node:assert/strict";
import { createServer } from "node:http";
import { after, before, describe, it } from "node:test";
import Fastify from "fastify";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { hashAgentCredential } from "./agent-credential-hash.js";
import { loadGatewayEnv, type GatewayEnv } from "./env.js";
import { registerMcpRoute } from "./mcp-route.js";
import { clearRegionLookupCache } from "./region-resolver.js";
import { resetGatewaySigningKeyCacheForTests } from "./oauth/keys.js";

const internalSecret = "test-internal-secret-16";
const gatewayBearer = "gateway-test-token-16chars";
const agentToken = "twiniti_agent_bbbbbbbbbbbbbbbbbbbbbbbb";
const credentialHash = hashAgentCredential(agentToken);
const sunset = "Sat, 04 Jan 2026 00:00:00 GMT";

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

let env: GatewayEnv;
let app: ReturnType<typeof Fastify>;
let baseUrl = "";
let regionalServer: ReturnType<typeof createServer>;
let privateKey: CryptoKey;

before(async () => {
  resetGatewaySigningKeyCacheForTests();
  regionalServer = createRegionalServer();
  await new Promise<void>((resolve) => regionalServer.listen(0, "127.0.0.1", resolve));
  const loopUrl = `http://127.0.0.1:${(regionalServer.address() as { port: number }).port}/mcp`;

  const keyPair = await generateKeyPair("ES256", { extractable: true });
  privateKey = keyPair.privateKey;
  const jwk = await exportJWK(privateKey);

  env = loadGatewayEnv({
    MCP_GATEWAY_BEARER_TOKEN: gatewayBearer,
    MCP_GATEWAY_INTERNAL_SECRET: internalSecret,
    LOOP_MCP_URL_US: loopUrl,
    LOOP_MCP_URL_EU: loopUrl,
    LOOP_MCP_URL_UK: loopUrl,
    MCP_OAUTH_ISSUER: "https://loop-mcp.test",
    MCP_OAUTH_RESOURCE: "https://loop-mcp.test",
    MCP_OAUTH_CONSENT_URL: "https://loop.test/oauth/consent",
    MCP_OAUTH_SIGNING_PRIVATE_JWK: JSON.stringify({ ...jwk, alg: "ES256", kid: "kid-test" }),
    MCP_OAUTH_SIGNING_KID: "kid-test",
    MCP_OAUTH_LEGACY_SUNSET_HTTP_DATE: sunset
  });

  app = Fastify({ logger: false });
  registerMcpRoute(app, env);
  await app.listen({ port: 0, host: "127.0.0.1" });
  const port = (app.server.address() as { port: number }).port;
  baseUrl = `http://127.0.0.1:${port}/mcp`;
  clearRegionLookupCache();
});

after(async () => {
  clearRegionLookupCache();
  await app.close();
  await new Promise<void>((resolve, reject) => regionalServer.close((error) => (error ? reject(error) : resolve())));
});

async function postMcp(headers: Record<string, string>) {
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

describe("legacy MCP deprecation headers on /mcp", () => {
  it("sends Deprecation and Sunset on the wire for legacy gateway bearer plus agent header", async () => {
    const response = await postMcp({
      authorization: `Bearer ${gatewayBearer}`,
      "x-twiniti-backend-loop": `Bearer ${agentToken}`
    });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("deprecation"), "true");
    assert.equal(response.headers.get("sunset"), sunset);
  });

  it("does not send deprecation headers for OAuth bearer requests", async () => {
    const accessToken = await new SignJWT({ sub: "grant-1", region: "us", scope: "contacts:read", client_id: "cid" })
      .setProtectedHeader({ alg: "ES256", kid: "kid-test" })
      .setIssuer(env.MCP_OAUTH_ISSUER)
      .setAudience(env.MCP_OAUTH_RESOURCE)
      .setExpirationTime("5m")
      .sign(privateKey);

    const response = await postMcp({
      authorization: `Bearer ${accessToken}`
    });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("deprecation"), null);
    assert.equal(response.headers.get("sunset"), null);
  });
});