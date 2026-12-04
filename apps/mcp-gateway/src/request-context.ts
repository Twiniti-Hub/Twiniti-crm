import type { FastifyRequest } from "fastify";
import { REGION_CODES, type BackendId, type GatewayRequestContext, type RegionCode } from "./types.js";
import type { GatewayEnv } from "./env.js";

const BACKEND_HEADER: Record<BackendId, string> = {
  loop: "x-twiniti-backend-loop",
  nt: "x-twiniti-backend-nt"
};

function readBearer(headerValue: string | string[] | undefined): string | undefined {
  if (!headerValue) return undefined;
  const raw = Array.isArray(headerValue) ? headerValue[0] : headerValue;
  const match = /^Bearer\s+(.+)$/i.exec(raw.trim());
  return match?.[1] ? `Bearer ${match[1]}` : undefined;
}

export function resolveRegion(request: FastifyRequest, env: GatewayEnv): RegionCode {
  const fromHeader = request.headers["x-twiniti-region"];
  const value = Array.isArray(fromHeader) ? fromHeader[0] : fromHeader;
  if (value && REGION_CODES.includes(value.toLowerCase() as RegionCode)) {
    return value.toLowerCase() as RegionCode;
  }
  return env.DEFAULT_REGION;
}

export function resolveGatewayBearer(request: FastifyRequest, env: GatewayEnv): boolean {
  if (!env.MCP_GATEWAY_BEARER_TOKEN) return true;
  const header = request.headers.authorization;
  const bearer = readBearer(header);
  if (!bearer) return false;
  return bearer === `Bearer ${env.MCP_GATEWAY_BEARER_TOKEN}`;
}

export function buildRequestContext(request: FastifyRequest, env: GatewayEnv): GatewayRequestContext {
  const region = resolveRegion(request, env);
  const backendAuth: Partial<Record<BackendId, string>> = {};
  for (const backendId of env.enabledBackends) {
    const headerName = BACKEND_HEADER[backendId];
    const fromHeader = readBearer(request.headers[headerName]);
    if (fromHeader) backendAuth[backendId] = fromHeader;
  }
  return { region, backendAuth };
}

export function missingBackendCredentialMessage(backendId: BackendId): string {
  const header = BACKEND_HEADER[backendId];
  return `Connect ${backendId} by sending ${header} with a Bearer token for this request`;
}