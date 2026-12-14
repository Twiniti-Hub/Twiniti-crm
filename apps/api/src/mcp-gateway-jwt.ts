import { createRemoteJWKSet, jwtVerify, type JWTPayload, type JWTVerifyGetKey } from "jose";
import type { AppEnv } from "@twiniti/config";

const GATEWAY_JWT_ALGORITHMS = ["ES256", "RS256", "EdDSA"];
const CLOCK_TOLERANCE_SECONDS = 5;

/** Verifies a gateway-signed JWT for one audience; rejects on any signature, issuer, audience or expiry failure. */
export type GatewayJwtVerifier = (token: string, audience: string) => Promise<JWTPayload>;

export type GatewayJwtConfig = Pick<AppEnv, "MCP_GATEWAY_OAUTH_ISSUER" | "MCP_GATEWAY_OAUTH_JWKS_URL">;

/** Returns null when the regional API is not configured to trust a gateway signer. */
export function createGatewayJwtVerifier(
  config: GatewayJwtConfig,
  keyResolver?: JWTVerifyGetKey
): GatewayJwtVerifier | null {
  const issuer = config.MCP_GATEWAY_OAUTH_ISSUER;
  if (!issuer) return null;
  const jwksUrl = config.MCP_GATEWAY_OAUTH_JWKS_URL;
  if (!keyResolver && !jwksUrl) return null;
  const getKey = keyResolver ?? createRemoteJWKSet(new URL(jwksUrl as string));
  return async (token, audience) => {
    const { payload } = await jwtVerify(token, getKey, {
      issuer,
      audience,
      algorithms: GATEWAY_JWT_ALGORITHMS,
      requiredClaims: ["exp"],
      clockTolerance: CLOCK_TOLERANCE_SECONDS
    });
    return payload;
  };
}
