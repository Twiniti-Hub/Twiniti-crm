import { oauthScopesForTool } from "@twiniti/contracts";
import type { BackendId, BackendTool, GatewayRequestContext, RegionCode } from "./types.js";
import type { GatewayEnv } from "./env.js";
import { proxyInternalMcp } from "./oauth/regional-client.js";

const MCP_PROTOCOL = "2025-06-18";

const JSON_RPC_HEADERS = {
  "content-type": "application/json",
  accept: "application/json, text/event-stream",
  "mcp-protocol-version": MCP_PROTOCOL
} as const;

type JsonRpcResponse = {
  jsonrpc: "2.0";
  id?: number | string | null;
  result?: unknown;
  error?: { code?: number; message?: string };
};

function backendUrl(env: GatewayEnv, backendId: BackendId, region: RegionCode): string | undefined {
  if (backendId === "loop") return env.loopUrls[region];
  return undefined;
}

function authorizationForBackend(context: GatewayRequestContext, backendId: BackendId): string | undefined {
  return context.backendAuth[backendId];
}

async function postOAuthInternalJsonRpc(
  env: GatewayEnv,
  context: GatewayRequestContext,
  method: string,
  params: unknown,
  id: number
): Promise<unknown> {
  if (!context.oauth) {
    throw new Error("OAuth context is required");
  }
  const body = JSON.stringify({ jsonrpc: "2.0", id, method, params });
  const response = await proxyInternalMcp(
    env,
    context.oauth.region,
    context.oauth.grantId,
    context.oauth.scopes.join(" "),
    {
      method: "POST",
      headers: { ...JSON_RPC_HEADERS },
      body
    }
  );
  const payload = (await response.json()) as JsonRpcResponse;
  if (!response.ok) {
    if (response.status === 403) {
      const error = new Error(payload.error?.message ?? "Forbidden") as Error & { statusCode: number };
      error.statusCode = 403;
      throw error;
    }
    throw new Error(payload.error?.message ?? `Backend MCP HTTP ${response.status}`);
  }
  if (payload.error) {
    throw new Error(payload.error.message ?? "Backend MCP error");
  }
  return payload.result;
}

export async function postJsonRpc(
  env: GatewayEnv,
  url: string,
  authorization: string | undefined,
  method: string,
  params: unknown,
  id: number,
  context?: GatewayRequestContext
): Promise<unknown> {
  if (context?.authMode === "oauth") {
    return postOAuthInternalJsonRpc(env, context, method, params, id);
  }
  if (!authorization) {
    throw new Error(`Missing credentials for backend request (${method})`);
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), env.MCP_BACKEND_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: {
        ...JSON_RPC_HEADERS,
        authorization
      },
      body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
      signal: controller.signal
    });
    const body = (await response.json()) as JsonRpcResponse;
    if (!response.ok) {
      throw new Error(body.error?.message ?? `Backend MCP HTTP ${response.status}`);
    }
    if (body.error) {
      throw new Error(body.error.message ?? "Backend MCP error");
    }
    return body.result;
  } finally {
    clearTimeout(timeout);
  }
}

export async function listBackendTools(
  env: GatewayEnv,
  backendId: BackendId,
  context: GatewayRequestContext,
  rpcId: number
): Promise<BackendTool[]> {
  if (context.authMode === "oauth") {
    const result = (await postOAuthInternalJsonRpc(env, context, "tools/list", {}, rpcId)) as {
      tools?: BackendTool[];
    };
    return result.tools ?? [];
  }
  const url = backendUrl(env, backendId, context.region);
  if (!url) return [];
  const auth = authorizationForBackend(context, backendId);
  if (!auth) return [];

  const result = (await postJsonRpc(env, url, auth, "tools/list", {}, rpcId, context)) as {
    tools?: BackendTool[];
  };
  return result.tools ?? [];
}

export async function callBackendTool(
  env: GatewayEnv,
  backendId: BackendId,
  toolName: string,
  args: Record<string, unknown>,
  context: GatewayRequestContext,
  rpcId: number
): Promise<unknown> {
  if (context.authMode !== "oauth") {
    const url = backendUrl(env, backendId, context.region);
    if (!url) throw new Error(`Backend "${backendId}" is not configured for region ${context.region}`);
    const auth = authorizationForBackend(context, backendId);
    return postJsonRpc(
      env,
      url,
      auth,
      "tools/call",
      { name: toolName, arguments: args },
      rpcId,
      context
    );
  }

  const requiredScopes = oauthScopesForTool(toolName);
  for (const scope of requiredScopes) {
    if (!context.oauth?.scopes.includes(scope)) {
      const error = new Error(`Missing required scope: ${scope}`) as Error & { statusCode: number; requiredScope: string };
      error.statusCode = 403;
      error.requiredScope = scope;
      throw error;
    }
  }

  return postOAuthInternalJsonRpc(env, context, "tools/call", { name: toolName, arguments: args }, rpcId);
}