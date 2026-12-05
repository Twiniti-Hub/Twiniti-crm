import type { FastifyRequest } from "fastify";
import { parseScopeList } from "@twiniti/contracts";
import { parseLoopAgentToken } from "./agent-credential-hash.js";
import { resolveRegionFromLoopAgentToken } from "./region-resolver.js";
import type { GatewayEnv } from "./env.js";
import { looksLikeGatewayAccessToken, verifyGatewayAccessToken } from "./oauth/keys.js";
import { type BackendId, type GatewayRequestContext, type RegionCode } from "./types.js";

const BACKEND_HEADER: Record<BackendId, string> = {
  loop: "x-twiniti-backend-loop"
};

function readBearerToken(headerValue: string | string[] | undefined): string | undefined {
  if (!headerValue) return undefined;
  const raw = Array.isArray(headerValue) ? headerValue[0] : headerValue;
  const match = /^Bearer\s+(.+)$/i.exec(raw.trim());
  return match?.[1];
}

function readBearer(headerValue: string | string[] | undefined): string | undefined {
  const token = readBearerToken(headerValue);
  return token ? `Bearer ${token}` : undefined;
}

export async function resolveGatewayAuthorization(
  request: FastifyRequest,
  env: GatewayEnv
): Promise<{ ok: true; legacy: boolean } | { ok: false }> {
  const token = readBearerToken(request.headers.authorization);
  if (!token) return { ok: false };

  if (looksLikeGatewayAccessToken(token)) {
    try {
      await verifyGatewayAccessToken(env, token);
      return { ok: true, legacy: false };
    } catch {
      return { ok: false };
    }
  }

  if (!env.MCP_GATEWAY_BEARER_TOKEN) return { ok: true, legacy: true };
  return token === env.MCP_GATEWAY_BEARER_TOKEN ? { ok: true, legacy: true } : { ok: false };
}

export async function buildRequestContext(
  request: FastifyRequest,
  env: GatewayEnv
): Promise<{ context: GatewayRequestContext } | { error: "unknown" | "ambiguous" | "unavailable" }> {
  const clientBearer = readBearerToken(request.headers.authorization);
  const spoofedRegion = request.headers["x-twiniti-region"];

  if (clientBearer && looksLikeGatewayAccessToken(clientBearer)) {
    try {
      const payload = await verifyGatewayAccessToken(env, clientBearer);
      const region = String(payload.region ?? "us") as RegionCode;
      if (spoofedRegion) {
        void spoofedRegion;
      }
      const grantId = String(payload.sub ?? "");
      const clientId = String(payload.client_id ?? "");
      const scopes = parseScopeList(String(payload.scope ?? ""));
      return {
        context: {
          region,
          backendAuth: {},
          authMode: "oauth",
          oauth: { grantId, clientId, scopes, region, rawAccessToken: clientBearer },
          clientBearer
        }
      };
    } catch {
      return { error: "unknown" };
    }
  }

  const backendAuth: Partial<Record<BackendId, string>> = {};
  for (const backendId of env.enabledBackends) {
    const headerName = BACKEND_HEADER[backendId];
    const fromHeader = readBearer(request.headers[headerName]);
    if (fromHeader) backendAuth[backendId] = fromHeader;
  }

  const loopToken = parseLoopAgentToken(request.headers[BACKEND_HEADER.loop]);
  let region: RegionCode = "us";
  if (loopToken) {
    const resolution = await resolveRegionFromLoopAgentToken(env, loopToken, {
      onDiagnostic: (event) => {
        request.log.warn(
          { region: event.region, httpStatus: event.status, kind: event.kind },
          "mcp_gateway_agent_credential_lookup_config_or_auth"
        );
      }
    });
    if (!resolution.ok) {
      return { error: resolution.reason };
    }
    region = resolution.region;
  }

  return {
    context: {
      region,
      backendAuth,
      authMode: "legacy",
      clientBearer
    }
  };
}

export function missingBackendCredentialMessage(backendId: BackendId): string {
  const header = BACKEND_HEADER[backendId];
  return `Connect ${backendId} by sending ${header} with a Bearer token for this request`;
}