import type { FastifyRequest } from "fastify";
import { parseLoopAgentToken } from "./agent-credential-hash.js";
import { resolveRegionFromLoopAgentToken } from "./region-resolver.js";
import type { GatewayEnv } from "./env.js";
import { type BackendId, type GatewayRequestContext, type RegionCode } from "./types.js";

const BACKEND_HEADER: Record<BackendId, string> = {
  loop: "x-twiniti-backend-loop"
};

function readBearer(headerValue: string | string[] | undefined): string | undefined {
  if (!headerValue) return undefined;
  const raw = Array.isArray(headerValue) ? headerValue[0] : headerValue;
  const match = /^Bearer\s+(.+)$/i.exec(raw.trim());
  return match?.[1] ? `Bearer ${match[1]}` : undefined;
}

export function resolveGatewayBearer(request: FastifyRequest, env: GatewayEnv): boolean {
  if (!env.MCP_GATEWAY_BEARER_TOKEN) return true;
  const header = request.headers.authorization;
  const bearer = readBearer(header);
  if (!bearer) return false;
  return bearer === `Bearer ${env.MCP_GATEWAY_BEARER_TOKEN}`;
}

export async function buildRequestContext(
  request: FastifyRequest,
  env: GatewayEnv
): Promise<{ context: GatewayRequestContext } | { error: "unknown" | "ambiguous" }> {
  const backendAuth: Partial<Record<BackendId, string>> = {};
  for (const backendId of env.enabledBackends) {
    const headerName = BACKEND_HEADER[backendId];
    const fromHeader = readBearer(request.headers[headerName]);
    if (fromHeader) backendAuth[backendId] = fromHeader;
  }

  const loopToken = parseLoopAgentToken(request.headers[BACKEND_HEADER.loop]);
  let region: RegionCode = "us";
  if (loopToken) {
    const resolution = await resolveRegionFromLoopAgentToken(env, loopToken);
    if (!resolution.ok) {
      return { error: resolution.reason };
    }
    region = resolution.region;
  }

  return { context: { region, backendAuth } };
}

export function missingBackendCredentialMessage(backendId: BackendId): string {
  const header = BACKEND_HEADER[backendId];
  return `Connect ${backendId} by sending ${header} with a Bearer token for this request`;
}