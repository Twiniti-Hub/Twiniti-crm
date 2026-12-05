import type { JWK } from "jose";
import type { GatewayEnv } from "../env.js";
import { loadGatewaySigningKey } from "./keys.js";

export async function assertGatewayProductionOAuthReady(env: GatewayEnv): Promise<void> {
  if (env.DEPLOYMENT_ENV !== "production") return;
  const jwkRaw = env.MCP_OAUTH_SIGNING_PRIVATE_JWK;
  if (!jwkRaw) throw new Error("MCP_OAUTH_SIGNING_PRIVATE_JWK is required when DEPLOYMENT_ENV=production");
  const parsed = JSON.parse(jwkRaw) as JWK;
  const jwkKid = typeof parsed.kid === "string" ? parsed.kid : undefined;
  if (!jwkKid || jwkKid !== env.MCP_OAUTH_SIGNING_KID) {
    throw new Error("MCP_OAUTH_SIGNING_KID does not match the JWK kid property");
  }
  if (typeof parsed.d !== "string" || !parsed.d) {
    throw new Error("MCP_OAUTH_SIGNING_PRIVATE_JWK must be a private signing JWK");
  }
  const alg = parsed.alg ?? "ES256";
  if (alg !== "ES256") {
    throw new Error("MCP_OAUTH_SIGNING_PRIVATE_JWK must use ES256");
  }
  await loadGatewaySigningKey(env);
}