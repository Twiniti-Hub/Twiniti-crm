import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import type { FastifyInstance } from "fastify";
import { createGatewayMcpServer } from "./gateway-server.js";
import type { GatewayEnv } from "./env.js";
import { buildRequestContext, resolveGatewayAuthorization } from "./request-context.js";
import { jsonRpcServiceUnavailableBody, REGION_LOOKUP_RETRY_AFTER_SECONDS, writeTransportError } from "./gateway-http.js";
import { legacyDeprecationHeaders } from "./legacy-auth-sunset.js";
import { wwwAuthenticateBearer } from "./oauth/challenge.js";
import type { GatewayRequestContext } from "./types.js";

export function registerMcpRoute(app: FastifyInstance, env: GatewayEnv): void {
  app.route({
    method: ["GET", "POST", "DELETE"],
    url: "/mcp",
    handler: async (request, reply) => {
      const auth = await resolveGatewayAuthorization(request, env);
      if (!auth.ok) {
        return reply
          .code(401)
          .header("www-authenticate", wwwAuthenticateBearer(env))
          .send({ jsonrpc: "2.0", id: null, error: { code: -32001, message: "Unauthorized" } });
      }

      const built = await buildRequestContext(request, env);
      if ("error" in built) {
        if (built.error === "unavailable") {
          const requestBody = request.body as { id?: unknown } | undefined;
          return reply
            .code(503)
            .header("Retry-After", String(REGION_LOOKUP_RETRY_AFTER_SECONDS))
            .send(jsonRpcServiceUnavailableBody(requestBody?.id));
        }
        return reply
          .code(401)
          .header("www-authenticate", wwwAuthenticateBearer(env))
          .send({ error: "Unauthorized" });
      }

      if (auth.legacy) {
        for (const [key, value] of Object.entries(legacyDeprecationHeaders())) {
          reply.raw.setHeader(key, value);
        }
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
        await transport.handleRequest(request.raw, reply.raw, request.body);
      } catch (error) {
        request.log.error(error, "MCP gateway request failed");
        writeTransportError(reply, error);
      }
    }
  });
}