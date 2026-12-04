import type { BackendId, BackendTool, GatewayRequestContext, RegionCode } from "./types.js";
import type { GatewayEnv } from "./env.js";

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
  const ntUrl = env.ntUrls[region];
  return ntUrl;
}

function authorizationForBackend(context: GatewayRequestContext, backendId: BackendId): string | undefined {
  return context.backendAuth[backendId];
}

export async function postJsonRpc(
  env: GatewayEnv,
  url: string,
  authorization: string | undefined,
  method: string,
  params: unknown,
  id: number
): Promise<unknown> {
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
  const url = backendUrl(env, backendId, context.region);
  if (!url) return [];
  const auth = authorizationForBackend(context, backendId);
  if (!auth) return [];

  const result = (await postJsonRpc(env, url, auth, "tools/list", {}, rpcId)) as {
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
  const url = backendUrl(env, backendId, context.region);
  if (!url) throw new Error(`Backend "${backendId}" is not configured for region ${context.region}`);
  const auth = authorizationForBackend(context, backendId);
  return postJsonRpc(
    env,
    url,
    auth,
    "tools/call",
    { name: toolName, arguments: args },
    rpcId
  );
}