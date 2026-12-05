import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import Fastify from "fastify";
import { createGatewayMcpServer } from "./gateway-server.js";
import { loadGatewayEnv } from "./env.js";
import { buildRequestContext, resolveGatewayBearer } from "./request-context.js";
import type { GatewayRequestContext } from "./types.js";

const env = loadGatewayEnv();
const app = Fastify({ logger: true });

app.get("/health", async () => ({
  status: "ok",
  service: "twiniti-mcp-gateway",
  environment: env.DEPLOYMENT_ENV,
  enabledBackends: env.enabledBackends,
  regionRouting: "loop-agent-token"
}));

function writeTransportError(
  reply: { raw: { headersSent: boolean; writeHead: (statusCode: number, headers: Record<string, string>) => void; end: (body: string) => void } },
  error: unknown
) {
  if (reply.raw.headersSent) return;
  reply.raw.writeHead(500, { "content-type": "application/json" });
  reply.raw.end(
    JSON.stringify({
      jsonrpc: "2.0",
      id: null,
      error: { code: -32603, message: error instanceof Error ? error.message : "Internal server error" }
    })
  );
}

app.route({
  method: ["GET", "POST", "DELETE"],
  url: "/mcp",
  handler: async (request, reply) => {
    if (!resolveGatewayBearer(request, env)) {
      return reply.code(401).send({ jsonrpc: "2.0", id: null, error: { code: -32001, message: "Unauthorized" } });
    }

    const built = await buildRequestContext(request, env);
    if ("error" in built) {
      return reply.code(401).send({ error: "Unauthorized" });
    }

    const contextHolder: { current: GatewayRequestContext } = {
      current: built.context
    };
    reply.hijack();

    const server = createGatewayMcpServer(env, () => contextHolder.current);
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true
    });
    transport.onerror = (error) => request.log.error(error, "MCP gateway transport error");
    reply.raw.once("close", () => {
      void transport.close();
      void server.close();
    });

    try {
      await server.connect(transport);
      const refreshed = await buildRequestContext(request, env);
      if ("error" in refreshed) {
        writeTransportError(reply, new Error("Unauthorized"));
        return;
      }
      contextHolder.current = refreshed.context;
      await transport.handleRequest(request.raw, reply.raw, request.body);
    } catch (error) {
      request.log.error(error, "MCP gateway request failed");
      writeTransportError(reply, error);
    }
  }
});

await app.listen({ port: env.PORT, host: "0.0.0.0" });