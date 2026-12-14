import assert from "node:assert/strict";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { after, before, describe, it } from "node:test";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { clearRegionLookupCache, resolveRegionFromLoopAgentToken } from "./region-resolver.js";
import { createGatewayMcpServer } from "./gateway-server.js";
import { buildRequestContext } from "./request-context.js";
import { jsonRpcServiceUnavailableBody, REGION_LOOKUP_RETRY_AFTER_SECONDS } from "./gateway-http.js";
import { loadGatewayEnv, type GatewayEnv } from "./env.js";
import { hashAgentCredential } from "./agent-credential-hash.js";

const internalSecret = "test-internal-secret-16";
const agentToken = "twiniti_agent_bbbbbbbbbbbbbbbbbbbbbbbb";
const credentialHash = hashAgentCredential(agentToken);

type Region = "us" | "eu" | "uk";

const ownership: Record<Region, boolean> = { us: true, eu: false, uk: false };
const lookupStatus: Partial<Record<Region, number>> = {};

function createRegionalServer(region: Region) {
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
      if (parsedBody.credentialHash === credentialHash && ownership[region]) {
        response.writeHead(204);
        response.end();
        return;
      }
      const status = lookupStatus[region] ?? 404;
      response.writeHead(status);
      response.end();
      return;
    }

    if (url !== "/mcp") {
      response.writeHead(404);
      response.end();
      return;
    }

    const body = parsedBody as { method: string; id: number; params?: { name?: string } };
    if (body.method === "tools/call") {
      response.writeHead(200, { "content-type": "application/json" });
      response.end(
        JSON.stringify({
          jsonrpc: "2.0",
          id: body.id,
          result: { content: [{ type: "text", text: JSON.stringify({ region, tool: body.params?.name }) }] }
        })
      );
      return;
    }
    response.writeHead(200, { "content-type": "application/json" });
    response.end(JSON.stringify({ jsonrpc: "2.0", id: body.id, result: { tools: [] } }));
  });
}

let env: GatewayEnv;
let gatewayUrl = "";
const regionalServers: Record<Region, ReturnType<typeof createServer>> = { us: undefined!, eu: undefined!, uk: undefined! };
let gatewayServer: ReturnType<typeof createServer>;

before(async () => {
  const loopUrls = {} as Record<Region, string>;
  for (const region of ["us", "eu", "uk"] as const) {
    regionalServers[region] = createRegionalServer(region);
    await new Promise<void>((resolve) => regionalServers[region].listen(0, "127.0.0.1", resolve));
    const port = (regionalServers[region].address() as { port: number }).port;
    loopUrls[region] = `http://127.0.0.1:${port}/mcp`;
  }

  env = loadGatewayEnv({
    MCP_GATEWAY_BEARER_TOKEN: "gateway-test-token-16chars",
    MCP_GATEWAY_INTERNAL_SECRET: internalSecret,
    REGION_LOOKUP_CACHE_TTL_MS: "60000",
    REGION_LOOKUP_TIMEOUT_MS: "3000",
    LOOP_MCP_URL_US: loopUrls.us,
    LOOP_MCP_URL_EU: loopUrls.eu,
    LOOP_MCP_URL_UK: loopUrls.uk,
    MCP_OAUTH_ISSUER: "https://loop-mcp.test",
    MCP_OAUTH_RESOURCE: "https://loop-mcp.test"
  });

  gatewayServer = createServer(async (request: IncomingMessage, response: ServerResponse) => {
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(Buffer.from(chunk));
    const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : undefined;
    const fakeRequest = {
      headers: Object.fromEntries(
        Object.entries(request.headers).map(([key, value]) => [key.toLowerCase(), Array.isArray(value) ? value[0] : value])
      )
    };
    const built = await buildRequestContext(fakeRequest as never, env);
    if ("error" in built) {
      if (built.error === "unavailable") {
        const requestId = body && typeof body === "object" && body !== null && "id" in body ? (body as { id?: unknown }).id : null;
        response.writeHead(503, {
          "content-type": "application/json",
          "Retry-After": String(REGION_LOOKUP_RETRY_AFTER_SECONDS)
        });
        response.end(JSON.stringify(jsonRpcServiceUnavailableBody(requestId)));
        return;
      }
      response.writeHead(401, { "content-type": "application/json" });
      response.end(JSON.stringify({ error: "Unauthorized" }));
      return;
    }
    const server = createGatewayMcpServer(env, () => built.context);
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    await server.connect(transport);
    await transport.handleRequest(request, response, body);
  });
  await new Promise<void>((resolve) => gatewayServer.listen(0, "127.0.0.1", resolve));
  gatewayUrl = `http://127.0.0.1:${(gatewayServer.address() as { port: number }).port}/mcp`;
});

after(async () => {
  clearRegionLookupCache();
  await Promise.all([
    ...(["us", "eu", "uk"] as const).map(
      (region) => new Promise<void>((resolve, reject) => regionalServers[region].close((error) => (error ? reject(error) : resolve())))
    ),
    new Promise<void>((resolve, reject) => gatewayServer.close((error) => (error ? reject(error) : resolve())))
  ]);
});

async function postGateway(headers: Record<string, string>, rpcBody: Record<string, unknown>) {
  const response = await fetch(gatewayUrl, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      "mcp-protocol-version": "2025-06-18",
      ...headers
    },
    body: JSON.stringify(rpcBody)
  });
  const payload = (await response.json()) as Record<string, unknown>;
  return { response, payload };
}

describe("gateway region from loop agent token", () => {
  it("resolves to 204 while another region returns 503", async () => {
    ownership.us = true;
    ownership.eu = false;
    ownership.uk = false;
    lookupStatus.eu = 503;
    clearRegionLookupCache();

    const resolution = await resolveRegionFromLoopAgentToken(env, agentToken);
    assert.deepEqual(resolution, { ok: true, region: "us" });

    const { response, payload } = await postGateway(
      { "x-twiniti-backend-loop": `Bearer ${agentToken}` },
      { jsonrpc: "2.0", id: 5, method: "tools/call", params: { name: "loop.search_contacts", arguments: {} } }
    );
    assert.equal(response.status, 200);
    const text = (payload.result as { content: Array<{ text: string }> }).content[0]?.text ?? "";
    assert.match(text, /"region":"us"/);
    delete lookupStatus.eu;
  });

  it("ignores spoofed X-Twiniti-Region and routes to the resolved region", async () => {
    ownership.us = true;
    ownership.eu = false;
    ownership.uk = false;
    clearRegionLookupCache();

    const { response, payload } = await postGateway(
      {
        "x-twiniti-backend-loop": `Bearer ${agentToken}`,
        "x-twiniti-region": "eu"
      },
      { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "loop.search_contacts", arguments: {} } }
    );
    assert.equal(response.status, 200);
    const text = (payload.result as { content: Array<{ text: string }> }).content[0]?.text ?? "";
    assert.match(text, /"region":"us"/);
  });

  it("returns 401 when the gateway internal secret is unset", async () => {
    const savedSecret = env.MCP_GATEWAY_INTERNAL_SECRET;
    env.MCP_GATEWAY_INTERNAL_SECRET = undefined;
    clearRegionLookupCache();

    const { response, payload } = await postGateway(
      { "x-twiniti-backend-loop": `Bearer ${agentToken}` },
      { jsonrpc: "2.0", id: 9, method: "tools/list" }
    );
    env.MCP_GATEWAY_INTERNAL_SECRET = savedSecret;
    assert.equal(response.status, 401);
    assert.deepEqual(payload, { error: "Unauthorized" });
  });

  it("returns 503 with Retry-After when a region responds 401 and others miss", async () => {
    ownership.us = false;
    ownership.eu = false;
    ownership.uk = false;
    lookupStatus.eu = 401;
    clearRegionLookupCache();

    const { response, payload } = await postGateway(
      { "x-twiniti-backend-loop": `Bearer ${agentToken}` },
      { jsonrpc: "2.0", id: 401, method: "tools/list" }
    );
    assert.equal(response.status, 503);
    assert.equal(response.headers.get("retry-after"), "30");
    assert.deepEqual(payload, jsonRpcServiceUnavailableBody(401));
    delete lookupStatus.eu;
  });

  it("returns 503 with Retry-After when a region is cold (5xx) and others miss", async () => {
    ownership.us = false;
    ownership.eu = false;
    ownership.uk = false;
    lookupStatus.eu = 503;
    clearRegionLookupCache();

    const { response, payload } = await postGateway(
      { "x-twiniti-backend-loop": `Bearer ${agentToken}` },
      { jsonrpc: "2.0", id: 44, method: "tools/list" }
    );
    assert.equal(response.status, 503);
    assert.equal(response.headers.get("retry-after"), "30");
    assert.deepEqual(payload, jsonRpcServiceUnavailableBody(44));
    delete lookupStatus.eu;
  });

  it("returns 401 for unknown tokens", async () => {
    ownership.us = false;
    ownership.eu = false;
    ownership.uk = false;
    clearRegionLookupCache();

    const { response, payload } = await postGateway(
      { "x-twiniti-backend-loop": "Bearer twiniti_agent_unknownunknownunknown" },
      { jsonrpc: "2.0", id: 4, method: "tools/list" }
    );
    assert.equal(response.status, 401);
    assert.deepEqual(payload, { error: "Unauthorized" });
  });

  it("returns 401 when lookup is ambiguous", async () => {
    clearRegionLookupCache();
    ownership.us = true;
    ownership.eu = true;
    ownership.uk = false;

    const resolution = await resolveRegionFromLoopAgentToken(env, agentToken, {
      lookupFetch: async (input) => {
        const url = input.toString();
        const port = Number(/127\.0\.0\.1:(\d+)/.exec(url)?.[1]);
        const region = (["us", "eu", "uk"] as const).find((code) => {
          const addr = regionalServers[code].address() as { port: number };
          return addr.port === port;
        });
        if (!region || !ownership[region]) return new Response(null, { status: 404 });
        return new Response(null, { status: 204 });
      }
    });
    assert.deepEqual(resolution, { ok: false, reason: "ambiguous" });
  });

  it("returns 401 for revoked tokens after cache TTL", async () => {
    ownership.us = true;
    ownership.eu = false;
    ownership.uk = false;
    clearRegionLookupCache();

    env.REGION_LOOKUP_CACHE_TTL_MS = 50;
    const first = await postGateway(
      { "x-twiniti-backend-loop": `Bearer ${agentToken}` },
      { jsonrpc: "2.0", id: 6, method: "tools/list" }
    );
    assert.equal(first.response.status, 200);

    ownership.us = false;
    const cached = await postGateway(
      { "x-twiniti-backend-loop": `Bearer ${agentToken}` },
      { jsonrpc: "2.0", id: 7, method: "tools/list" }
    );
    assert.equal(cached.response.status, 200);

    await new Promise((resolve) => setTimeout(resolve, 60));
    const afterRevoke = await postGateway(
      { "x-twiniti-backend-loop": `Bearer ${agentToken}` },
      { jsonrpc: "2.0", id: 8, method: "tools/list" }
    );
    assert.equal(afterRevoke.response.status, 401);
    assert.deepEqual(afterRevoke.payload, { error: "Unauthorized" });
  });
});