import type { JWK } from "jose";
import type { GatewayEnv } from "../env.js";
import { loadGatewaySigningKey } from "./keys.js";

export async function assertGatewayProductionOAuthReady(env: GatewayEnv): Promise<void> {
  if (env.DEPLOYMENT_ENV !== "production") return;
  const key = await loadGatewaySigningKey(env);
  if (key.kid !== env.MCP_OAUTH_SIGNING_KID) {
    throw new Error("MCP_OAUTH_SIGNING_KID does not match the configured signing key");
  }
  const jwkRaw = env.MCP_OAUTH_SIGNING_PRIVATE_JWK;
  if (!jwkRaw) throw new Error("MCP_OAUTH_SIGNING_PRIVATE_JWK is required when DEPLOYMENT_ENV=production");
  const parsed = JSON.parse(jwkRaw) as JWK;
  if (typeof parsed.d !== "string" || !parsed.d) {
    throw new Error("MCP_OAUTH_SIGNING_PRIVATE_JWK must be a private signing JWK");
  }
  const alg = parsed.alg ?? "ES256";
  if (alg !== "ES256") {
    throw new Error("MCP_OAUTH_SIGNING_PRIVATE_JWK must use ES256");
  }
}