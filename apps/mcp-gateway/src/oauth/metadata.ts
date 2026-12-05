import { MCP_OAUTH_SCOPES_SUPPORTED } from "@twiniti/contracts";
import type { GatewayEnv } from "../env.js";

export function protectedResourceMetadata(env: GatewayEnv) {
  return {
    resource: env.MCP_OAUTH_RESOURCE,
    authorization_servers: [env.MCP_OAUTH_ISSUER],
    scopes_supported: [...MCP_OAUTH_SCOPES_SUPPORTED],
    bearer_methods_supported: ["header"],
    resource_name: "Twiniti Loop"
  };
}

export function authorizationServerMetadata(env: GatewayEnv) {
  const origin = env.MCP_OAUTH_ISSUER;
  return {
    issuer: origin,
    authorization_endpoint: `${origin}/authorize`,
    token_endpoint: `${origin}/token`,
    registration_endpoint: `${origin}/register`,
    revocation_endpoint: `${origin}/revoke`,
    jwks_uri: `${origin}/.well-known/jwks.json`,
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none", "private_key_jwt"],
    scopes_supported: [...MCP_OAUTH_SCOPES_SUPPORTED],
    authorization_response_iss_parameter_supported: true,
    client_id_metadata_document_supported: true
  };
}