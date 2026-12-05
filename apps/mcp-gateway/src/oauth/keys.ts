import { createLocalJWKSet, exportJWK, generateKeyPair, importJWK, type JWK, SignJWT, jwtVerify } from "jose";
import type { GatewayEnv } from "../env.js";

export type GatewaySigningKey = {
  kid: string;
  privateKey: CryptoKey;
  publicJwk: JWK;
};

let cachedKeys: GatewaySigningKey | null = null;

export async function loadGatewaySigningKey(env: GatewayEnv): Promise<GatewaySigningKey> {
  if (cachedKeys) return cachedKeys;
  const kid = env.MCP_OAUTH_SIGNING_KID ?? "gateway-oauth-1";
  if (env.DEPLOYMENT_ENV === "production" && !env.MCP_OAUTH_SIGNING_PRIVATE_JWK) {
    throw new Error("MCP_OAUTH_SIGNING_PRIVATE_JWK is required when DEPLOYMENT_ENV=production");
  }
  if (env.MCP_OAUTH_SIGNING_PRIVATE_JWK) {
    const parsed = JSON.parse(env.MCP_OAUTH_SIGNING_PRIVATE_JWK) as JWK;
    if (env.DEPLOYMENT_ENV === "production" && (typeof parsed.d !== "string" || !parsed.d)) {
      throw new Error("MCP_OAUTH_SIGNING_PRIVATE_JWK must be a private signing JWK when DEPLOYMENT_ENV=production");
    }
    const privateKey = (await importJWK(parsed, parsed.alg ?? "ES256")) as CryptoKey;
    const publicJwk = { ...parsed };
    delete publicJwk.d;
    delete publicJwk.p;
    delete publicJwk.q;
    delete publicJwk.dp;
    delete publicJwk.dq;
    delete publicJwk.qi;
    publicJwk.kid = kid;
    publicJwk.alg = parsed.alg ?? "ES256";
    publicJwk.use = "sig";
    cachedKeys = { kid, privateKey, publicJwk };
    return cachedKeys;
  }
  const { publicKey, privateKey } = await generateKeyPair("ES256");
  const publicJwk = await exportJWK(publicKey);
  publicJwk.kid = kid;
  publicJwk.alg = "ES256";
  publicJwk.use = "sig";
  cachedKeys = { kid, privateKey, publicJwk };
  return cachedKeys;
}

export function resetGatewaySigningKeyCacheForTests() {
  cachedKeys = null;
}

export async function gatewayJwksDocument(env: GatewayEnv) {
  const key = await loadGatewaySigningKey(env);
  return { keys: [key.publicJwk] };
}

export async function signGatewayJwt(
  env: GatewayEnv,
  claims: Record<string, unknown>,
  options: { audience: string | string[]; expiresInSeconds: number }
) {
  const key = await loadGatewaySigningKey(env);
  return new SignJWT(claims)
    .setProtectedHeader({ alg: "ES256", kid: key.kid })
    .setIssuer(env.MCP_OAUTH_ISSUER)
    .setAudience(options.audience)
    .setIssuedAt()
    .setExpirationTime(`${options.expiresInSeconds}s`)
    .sign(key.privateKey);
}

export async function verifyGatewayAccessToken(env: GatewayEnv, token: string) {
  const key = await loadGatewaySigningKey(env);
  const jwks = createLocalJWKSet({ keys: [{ ...key.publicJwk }] });
  const { payload } = await jwtVerify(token, jwks, {
    issuer: env.MCP_OAUTH_ISSUER,
    audience: env.MCP_OAUTH_RESOURCE,
    algorithms: ["ES256"]
  });
  return payload;
}

export function looksLikeGatewayAccessToken(value: string): boolean {
  return value.split(".").length === 3;
}