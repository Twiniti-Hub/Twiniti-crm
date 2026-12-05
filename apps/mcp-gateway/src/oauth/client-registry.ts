import { createHash } from "node:crypto";
import { createLocalJWKSet, jwtVerify, SignJWT } from "jose";
import type { GatewayEnv } from "../env.js";
import { fetchCimdClientDocument } from "./cimd-fetch.js";
import { loadGatewaySigningKey } from "./keys.js";
import { validateRedirectUris } from "./redirect-uri-policy.js";

export type RegisteredClient = {
  clientId: string;
  clientName?: string;
  redirectUris: string[];
};

export { validateRedirectUris };

export async function registerDynamicClient(env: GatewayEnv, input: { redirect_uris: string[]; client_name?: string }) {
  const validation = validateRedirectUris(input.redirect_uris);
  if (validation) throw new Error(validation);
  const key = await loadGatewaySigningKey(env);
  const clientId = await new SignJWT({
    redirect_uris: input.redirect_uris,
    client_name: input.client_name ?? "MCP client"
  })
    .setProtectedHeader({ alg: "ES256", kid: key.kid })
    .setIssuer(env.MCP_OAUTH_ISSUER)
    .setIssuedAt()
    .sign(key.privateKey);

  return {
    client_id: clientId,
    client_id_issued_at: Math.floor(Date.now() / 1000),
    client_name: input.client_name,
    redirect_uris: input.redirect_uris,
    grant_types: ["authorization_code", "refresh_token"],
    response_types: ["code"],
    token_endpoint_auth_method: "none"
  };
}

async function verifyDcrClientId(env: GatewayEnv, clientId: string): Promise<RegisteredClient | null> {
  try {
    const key = await loadGatewaySigningKey(env);
    const { payload } = await jwtVerify(clientId, createLocalJWKSet({ keys: [key.publicJwk] }), {
      issuer: env.MCP_OAUTH_ISSUER,
      algorithms: ["ES256"]
    });
    const redirectUris = Array.isArray(payload.redirect_uris)
      ? payload.redirect_uris.filter((uri): uri is string => typeof uri === "string")
      : [];
    if (redirectUris.length === 0) return null;
    return {
      clientId,
      clientName: typeof payload.client_name === "string" ? payload.client_name : undefined,
      redirectUris
    };
  } catch {
    return null;
  }
}

export async function resolveOAuthClient(env: GatewayEnv, clientId: string): Promise<RegisteredClient | null> {
  if (clientId.startsWith("https://")) {
    return fetchCimdClientDocument(clientId);
  }
  return verifyDcrClientId(env, clientId);
}

export function sha256Base64Url(value: string): string {
  return createHash("sha256").update(value).digest("base64url");
}