import type { GatewayEnv } from "./env.js";
import { wwwAuthenticateBearer } from "./oauth/challenge.js";

export const REGION_LOOKUP_RETRY_AFTER_SECONDS = 30;
export const SERVICE_TEMPORARILY_UNAVAILABLE_MESSAGE = "Service temporarily unavailable, retry shortly";

export type HijackedReply = {
  raw: {
    headersSent: boolean;
    writeHead: (statusCode: number, headers: Record<string, string>) => void;
    end: (body: string) => void;
  };
  header?: (name: string, value: string) => unknown;
};

export function sendGatewayUnauthorized(reply: HijackedReply, env: GatewayEnv) {
  if (reply.raw.headersSent) return;
  reply.raw.writeHead(401, {
    "content-type": "application/json",
    "www-authenticate": wwwAuthenticateBearer(env)
  });
  reply.raw.end(JSON.stringify({ error: "Unauthorized" }));
}

export function writeTransportError(reply: HijackedReply, error: unknown) {
  if (reply.raw.headersSent) return;
  reply.raw.writeHead(500, { "content-type": "application/json" });
  reply.raw.end(
    JSON.stringify({
      jsonrpc: "2.0",
      id: null,
      error: { code: -32603, message: error instanceof Error ? error.message : "Internal server error" }
    })
  );
}

export function legacyDeprecationHeaders(env: GatewayEnv): Record<string, string> {
  const sunset = env.MCP_OAUTH_LEGACY_SUNSET_HTTP_DATE ?? "Sat, 04 Jan 2026 00:00:00 GMT";
  return {
    Deprecation: "true",
    Sunset: sunset
  };
}

export function jsonRpcServiceUnavailableBody(requestId: unknown = null) {
  return {
    jsonrpc: "2.0" as const,
    id: requestId ?? null,
    error: { code: -32003, message: SERVICE_TEMPORARILY_UNAVAILABLE_MESSAGE }
  };
}