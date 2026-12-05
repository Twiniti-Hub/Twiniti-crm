import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import Fastify from "fastify";
import { createGatewayMcpServer } from "./gateway-server.js";
import { loadGatewayEnv } from "./env.js";
import { buildRequestContext, resolveGatewayAuthorization } from "./request-context.js";
import {
  jsonRpcServiceUnavailableBody,
  legacyDeprecationHeaders,
  REGION_LOOKUP_RETRY_AFTER_SECONDS,
  sendGatewayUnauthorized,
  writeTransportError
} from "./gateway-http.js";
import { registerOAuthRoutes } from "./oauth/register-routes.js";
import { wwwAuthenticateBearer } from "./oauth/challenge.js";
import type { GatewayRequestContext } from "./types.js";

const env = loadGatewayEnv();
const app = Fastify({ logger: true });

registerOAuthRoutes(app, env);

app.get("/health", async () => ({
  status: "ok",
  service: "twiniti-mcp-gateway",
  environment: env.DEPLOYMENT_ENV,
  enabledBackends: env.enabledBackends,
  regionRouting: "loop-agent-token-or-oauth",
  oauthIssuer: env.MCP_OAUTH_ISSUER,
  oauthResource: env.MCP_OAUTH_RESOURCE
}));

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
      for (const [key, value] of Object.entries(legacyDeprecationHeaders(env))) {
        void reply.header(key, value);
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
      const refreshed = await buildRequestContext(request, env);
      if ("error" in refreshed) {
        sendGatewayUnauthorized(reply, env);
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