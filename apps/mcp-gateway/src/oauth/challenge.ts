import { MCP_OAUTH_SCOPES_SUPPORTED } from "@twiniti/contracts";
import type { GatewayEnv } from "../env.js";

export function protectedResourceMetadataUrl(env: GatewayEnv): string {
  return `${env.MCP_OAUTH_RESOURCE}/.well-known/oauth-protected-resource`;
}

export function defaultOAuthScopeHeader(): string {
  return MCP_OAUTH_SCOPES_SUPPORTED.join(" ");
}

export function wwwAuthenticateBearer(env: GatewayEnv, scope = defaultOAuthScopeHeader(), error?: string, errorDescription?: string) {
  const parts = [
    `resource_metadata="${protectedResourceMetadataUrl(env)}"`,
    `scope="${scope}"`
  ];
  if (error) parts.push(`error="${error}"`);
  if (errorDescription) parts.push(`error_description="${errorDescription}"`);
  return `Bearer ${parts.join(", ")}`;
}

export function toolWwwAuthenticateMeta(env: GatewayEnv, scope: string, error: string, errorDescription: string) {
  return {
    "mcp/www_authenticate": wwwAuthenticateBearer(env, scope, error, errorDescription)
  };
}

export function insufficientScopeHeaders(env: GatewayEnv, requiredScope: string): Record<string, string> {
  return {
    "www-authenticate": wwwAuthenticateBearer(env, requiredScope, "insufficient_scope", `Missing scope: ${requiredScope}`)
  };
}