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

export const GATEWAY_SERVER_INFO = { name: "twiniti-mcp-gateway", version: "0.1.0" } as const;

export function createGatewayMcpServer(env: GatewayEnv, getContext: () => GatewayRequestContext) {
  const server = new Server(GATEWAY_SERVER_INFO, { capabilities: { tools: {} } });

  server.setRequestHandler(ListToolsRequestSchema, async (_request: ListToolsRequest) => {
    const context = getContext();
    const tools: Array<{
      name: string;
      description?: string;
      inputSchema?: Record<string, unknown>;
    }> = [];
    let rpcId = 10;
    for (const backendId of env.enabledBackends) {
      if (!context.backendAuth[backendId]) continue;
      const backendTools = await listBackendTools(env, backendId, context, rpcId++);
      const label = displayNameForBackend(backendId);
      for (const tool of backendTools) {
        tools.push({
          name: namespacedToolName(backendId, tool.name),
          description: tool.description ? `[${label}] ${tool.description}` : `[${label}] ${tool.name}`,
          inputSchema: tool.inputSchema
        });
      }
    }
    return { tools };
  });

  server.setRequestHandler(CallToolRequestSchema, async (request: CallToolRequest) => {
    const context = getContext();
    const { backendId, toolName } = parseNamespacedToolName(request.params.name, env.enabledBackends);
    if (!context.backendAuth[backendId]) {
      throw new Error(missingBackendCredentialMessage(backendId));
    }
    const args = (request.params.arguments ?? {}) as Record<string, unknown>;
    return (await callBackendTool(env, backendId, toolName, args, context, 42)) as {
      content: Array<{ type: "text"; text: string }>;
    };
  });

  return server;
}