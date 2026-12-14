import { oauthScopesForTool } from "@twiniti/contracts";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
  type CallToolRequest,
  type ListToolsRequest
} from "@modelcontextprotocol/sdk/types.js";
import { callBackendTool, listBackendTools } from "./backend-client.js";
import type { GatewayEnv } from "./env.js";
import { displayNameForBackend, namespacedToolName, parseNamespacedToolName } from "./namespacing.js";
import { missingBackendCredentialMessage } from "./request-context.js";
import type { GatewayRequestContext } from "./types.js";
import { toolWwwAuthenticateMeta } from "./oauth/challenge.js";

export const GATEWAY_SERVER_INFO = { name: "twiniti-mcp-gateway", version: "0.1.0" } as const;

type GatewayTool = {
  name: string;
  description?: string;
  inputSchema?: Record<string, unknown>;
  annotations?: Record<string, unknown>;
  _meta?: Record<string, unknown>;
};

export function createGatewayMcpServer(env: GatewayEnv, getContext: () => GatewayRequestContext) {
  const server = new Server(GATEWAY_SERVER_INFO, { capabilities: { tools: {} } });

  server.setRequestHandler(ListToolsRequestSchema, async (_request: ListToolsRequest) => {
    const context = getContext();
    const tools: GatewayTool[] = [];
    let rpcId = 10;
    for (const backendId of env.enabledBackends) {
      if (context.authMode === "legacy" && !context.backendAuth[backendId]) continue;
      const backendTools = await listBackendTools(env, backendId, context, rpcId++);
      const label = displayNameForBackend(backendId);
      for (const tool of backendTools) {
        const namespaced = namespacedToolName(backendId, tool.name);
        const scopes = oauthScopesForTool(tool.name);
        tools.push({
          name: namespaced,
          description: tool.description ? `[${label}] ${tool.description}` : `[${label}] ${tool.name}`,
          inputSchema: tool.inputSchema,
          annotations: tool.annotations,
          _meta: {
            ...(tool._meta ?? {}),
            securitySchemes: [{ type: "oauth2", scopes }]
          }
        });
      }
    }
    return { tools };
  });

  server.setRequestHandler(CallToolRequestSchema, async (request: CallToolRequest) => {
    const context = getContext();
    const { backendId, toolName } = parseNamespacedToolName(request.params.name, env.enabledBackends);
    if (context.authMode === "legacy" && !context.backendAuth[backendId]) {
      throw new Error(missingBackendCredentialMessage(backendId));
    }
    const args = (request.params.arguments ?? {}) as Record<string, unknown>;
    try {
      return (await callBackendTool(env, backendId, toolName, args, context, 42)) as {
        content: Array<{ type: "text"; text: string }>;
      };
    } catch (error) {
      const scoped = error as Error & { statusCode?: number; requiredScope?: string };
      if (scoped.statusCode === 403 && scoped.requiredScope) {
        const metaError = {
          content: [{ type: "text" as const, text: scoped.message }],
          isError: true,
          _meta: toolWwwAuthenticateMeta(env, scoped.requiredScope, "insufficient_scope", scoped.message)
        };
        return metaError;
      }
      throw error;
    }
  });

  return server;
}