import assert from "node:assert/strict";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { after, before, describe, it } from "node:test";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { createGatewayMcpServer } from "./gateway-server.js";
import type { GatewayEnv } from "./env.js";
import type { GatewayRequestContext } from "./types.js";

const loopTools = [
  { name: "search_contacts", description: "Search contacts", inputSchema: { type: "object" } }
];
const ntTools = [{ name: "whoami", description: "Account profile", inputSchema: { type: "object" } }];

function mockMcpBackend(tools: typeof loopTools) {
  return createServer(async (request, response) => {
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(Buffer.from(chunk));
    const body = chunks.length ? (JSON.parse(Buffer.concat(chunks).toString("utf8")) as { method: string; id: number; params?: { name?: string } }) : undefined;
    if (!body) {
      response.writeHead(400);
      response.end();
      return;
    }
    if (body.method === "tools/list") {
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify({ jsonrpc: "2.0", id: body.id, result: { tools } }));
      return;
    }
    if (body.method === "tools/call") {
      response.writeHead(200, { "content-type": "application/json" });
      response.end(
        JSON.stringify({
          jsonrpc: "2.0",
          id: body.id,
          result: { content: [{ type: "text", text: JSON.stringify({ tool: body.params?.name }) }] }
        })
      );
      return;
    }
    response.writeHead(200, { "content-type": "application/json" });
    response.end(JSON.stringify({ jsonrpc: "2.0", id: body.id, result: {} }));
  });
}

let loopUrl = "";
let ntUrl = "";
let gatewayUrl = "";
let loopServer: ReturnType<typeof createServer>;
let ntServer: ReturnType<typeof createServer>;
let gatewayServer: ReturnType<typeof createServer>;

const testEnv: GatewayEnv = {
  PORT: 0,
  DEPLOYMENT_ENV: "development",
  MCP_GATEWAY_BEARER_TOKEN: "gateway-test-token-16chars",
  DEFAULT_REGION: "us",
  ENABLED_BACKENDS: "loop,nt",
  LOOP_MCP_URL_US: "http://127.0.0.1:1/mcp",
  LOOP_MCP_URL_EU: "http://127.0.0.1:1/mcp",
  LOOP_MCP_URL_UK: "http://127.0.0.1:1/mcp",
  NT_MCP_URL_US: "http://127.0.0.1:2/mcp",
  NT_MCP_URL_EU: "http://127.0.0.1:2/mcp",
  NT_MCP_URL_UK: "http://127.0.0.1:2/mcp",
  MCP_BACKEND_TIMEOUT_MS: 5_000,
  enabledBackends: ["loop", "nt"],
  loopUrls: { us: "", eu: "", uk: "" },
  ntUrls: { us: "", eu: "", uk: "" }
};

const testContext: GatewayRequestContext = {
  region: "us",
  backendAuth: {
    loop: "Bearer loop-agent",
    nt: "Bearer nt-oauth"
  }
};

before(async () => {
  loopServer = mockMcpBackend(loopTools);
  ntServer = mockMcpBackend(ntTools);
  await Promise.all([
    new Promise<void>((resolve) => loopServer.listen(0, "127.0.0.1", resolve)),
    new Promise<void>((resolve) => ntServer.listen(0, "127.0.0.1", resolve))
  ]);
  const loopPort = (loopServer.address() as { port: number }).port;
  const ntPort = (ntServer.address() as { port: number }).port;
  loopUrl = `http://127.0.0.1:${loopPort}/mcp`;
  ntUrl = `http://127.0.0.1:${ntPort}/mcp`;
  testEnv.loopUrls = { us: loopUrl, eu: loopUrl, uk: loopUrl };
  testEnv.ntUrls = { us: ntUrl, eu: ntUrl, uk: ntUrl };

  gatewayServer = createServer(async (request: IncomingMessage, response: ServerResponse) => {
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(Buffer.from(chunk));
    const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : undefined;
    const server = createGatewayMcpServer(testEnv, () => testContext);
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true
    });
    await server.connect(transport);
    await transport.handleRequest(request, response, body);
  });
  await new Promise<void>((resolve) => gatewayServer.listen(0, "127.0.0.1", resolve));
  const gatewayPort = (gatewayServer.address() as { port: number }).port;
  gatewayUrl = `http://127.0.0.1:${gatewayPort}/mcp`;
});

after(async () => {
  await Promise.all([
    new Promise<void>((resolve, reject) => loopServer.close((error) => (error ? reject(error) : resolve()))),
    new Promise<void>((resolve, reject) => ntServer.close((error) => (error ? reject(error) : resolve()))),
    new Promise<void>((resolve, reject) => gatewayServer.close((error) => (error ? reject(error) : resolve())))
  ]);
});

async function postGateway(body: Record<string, unknown>) {
  const response = await fetch(gatewayUrl, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      "mcp-protocol-version": "2025-06-18"
    },
    body: JSON.stringify(body)
  });
  return { response, payload: (await response.json()) as Record<string, unknown> };
}

describe("Twiniti MCP gateway", () => {
  it("aggregates namespaced tools from connected backends", async () => {
    const { response, payload } = await postGateway({ jsonrpc: "2.0", id: 1, method: "tools/list" });
    assert.equal(response.status, 200);
    const tools = (payload.result as { tools: Array<{ name: string }> }).tools;
    assert.ok(tools.some((tool) => tool.name === "loop.search_contacts"));
    assert.ok(tools.some((tool) => tool.name === "nt.whoami"));
  });

  it("routes tools/call to the correct backend by prefix", async () => {
    const { response, payload } = await postGateway({
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: { name: "nt.whoami", arguments: {} }
    });
    assert.equal(response.status, 200);
    const content = (payload.result as { content: Array<{ text: string }> }).content;
    assert.match(content[0]?.text ?? "", /"tool":"whoami"/);
  });
});