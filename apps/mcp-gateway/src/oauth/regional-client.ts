import {
  mcpAssertionAudience,
  parseRegionPrefixedToken,
  type RegionCode
} from "@twiniti/contracts";
import type { GatewayEnv } from "../env.js";
import { signGatewayJwt } from "./keys.js";

export const MCP_GATEWAY_ASSERTION_HEADER = "x-mcp-gateway-assertion";

function internalBaseUrl(env: GatewayEnv, region: RegionCode): string | undefined {
  const loopMcp = env.loopUrls[region];
  if (!loopMcp) return undefined;
  const parsed = new URL(loopMcp);
  parsed.pathname = "";
  parsed.search = "";
  parsed.hash = "";
  return parsed.toString().replace(/\/$/, "");
}

export async function postInternalRegional(
  env: GatewayEnv,
  region: RegionCode,
  path: string,
  body: unknown
): Promise<Response> {
  const base = internalBaseUrl(env, region);
  if (!base || !env.MCP_GATEWAY_INTERNAL_SECRET) {
    throw new Error("Regional internal route is not configured");
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), env.MCP_BACKEND_TIMEOUT_MS);
  try {
    return await fetch(`${base}${path}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${env.MCP_GATEWAY_INTERNAL_SECRET}`
      },
      body: JSON.stringify(body),
      signal: controller.signal
    });
  } finally {
    clearTimeout(timeout);
  }
}

export async function signGatewayAssertion(
  env: GatewayEnv,
  region: RegionCode,
  grantId: string,
  scope: string
) {
  return signGatewayJwt(
    env,
    { gid: grantId, scope },
    { audience: mcpAssertionAudience(region), expiresInSeconds: env.MCP_OAUTH_ASSERTION_TTL_SECONDS }
  );
}

export async function proxyInternalMcp(
  env: GatewayEnv,
  region: RegionCode,
  grantId: string,
  scope: string,
  rawRequest: { method: string; headers: Record<string, string>; body?: string }
) {
  const assertion = await signGatewayAssertion(env, region, grantId, scope);
  const base = internalBaseUrl(env, region);
  if (!base) throw new Error(`Loop backend is not configured for region ${region}`);
  const headers: Record<string, string> = {
    ...rawRequest.headers,
    authorization: `Bearer ${env.MCP_GATEWAY_INTERNAL_SECRET ?? ""}`,
    [MCP_GATEWAY_ASSERTION_HEADER]: assertion
  };
  delete headers["x-twiniti-region"];
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), env.MCP_BACKEND_TIMEOUT_MS);
  try {
    return await fetch(`${base}/internal/mcp-gateway/mcp`, {
      method: rawRequest.method,
      headers,
      body: rawRequest.body,
      signal: controller.signal
    });
  } finally {
    clearTimeout(timeout);
  }
}

export function regionFromOpaqueValue(value: string): RegionCode | null {
  return parseRegionPrefixedToken(value)?.region ?? null;
}