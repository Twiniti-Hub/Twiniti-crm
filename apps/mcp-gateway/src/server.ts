import Fastify from "fastify";
import { loadGatewayEnv } from "./env.js";
import { initLegacyAuthSunset } from "./legacy-auth-sunset.js";
import { registerMcpRoute } from "./mcp-route.js";
import { assertGatewayProductionOAuthReady } from "./oauth/production-oauth.js";
import { registerOAuthRoutes } from "./oauth/register-routes.js";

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

initLegacyAuthSunset(env, (message) => {
  app.log.warn(message);
});
registerMcpRoute(app, env);

await assertGatewayProductionOAuthReady(env);
await app.listen({ port: env.PORT, host: "0.0.0.0" });