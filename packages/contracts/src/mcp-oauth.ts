import { z } from "zod";

export const MCP_OAUTH_SCOPES = [
  "contacts:read",
  "segments:read",
  "contacts:create",
  "contacts:update",
  "campaigns:create",
  "campaigns:preview",
  "email_events:write"
] as const;

export type McpOAuthScope = (typeof MCP_OAUTH_SCOPES)[number];

/** Scopes advertised in PRM / 401 challenges (full subscriber surface at launch). */
export const MCP_OAUTH_SCOPES_SUPPORTED: readonly McpOAuthScope[] = MCP_OAUTH_SCOPES;

export const MCP_OAUTH_READ_SCOPES: readonly McpOAuthScope[] = [
  "contacts:read",
  "segments:read",
  "campaigns:preview"
];

export const MCP_OAUTH_MEMBER_GRANTABLE_SCOPES: readonly McpOAuthScope[] = [
  ...MCP_OAUTH_READ_SCOPES,
  "contacts:create",
  "contacts:update",
  "campaigns:create",
  "email_events:write"
];

export const MCP_OAUTH_ADMIN_GRANTABLE_SCOPES: readonly McpOAuthScope[] = MCP_OAUTH_SCOPES;

export function scopesForMemberRole(role: string | undefined): readonly McpOAuthScope[] {
  return role === "admin" ? MCP_OAUTH_ADMIN_GRANTABLE_SCOPES : MCP_OAUTH_MEMBER_GRANTABLE_SCOPES;
}

export function parseScopeList(value: string | undefined): McpOAuthScope[] {
  if (!value?.trim()) return [];
  const allowed = new Set<string>(MCP_OAUTH_SCOPES);
  return value
    .split(/\s+/)
    .map((part) => part.trim())
    .filter((part): part is McpOAuthScope => allowed.has(part));
}

export function intersectScopes(requested: readonly string[], allowed: readonly string[]): McpOAuthScope[] {
  const allow = new Set(allowed);
  return requested.filter((scope): scope is McpOAuthScope => allow.has(scope as McpOAuthScope));
}

export type McpToolAnnotationHints = {
  readOnlyHint: boolean;
  destructiveHint: boolean;
  openWorldHint: boolean;
  idempotentHint?: boolean;
};

export const MCP_TOOL_SCOPE_BY_NAME: Record<string, McpOAuthScope> = {
  search_contacts: "contacts:read",
  get_contact: "contacts:read",
  get_contact_timeline: "contacts:read",
  list_segments: "segments:read",
  get_segment: "segments:read",
  estimate_segment_size: "segments:read",
  create_contact: "contacts:create",
  upsert_contact: "contacts:update",
  update_contact: "contacts:update",
  create_campaign_draft: "campaigns:create",
  get_campaign_status: "campaigns:preview",
  log_outbound_email: "email_events:write"
};

export const MCP_TOOL_ANNOTATIONS: Record<string, McpToolAnnotationHints> = {
  search_contacts: { readOnlyHint: true, destructiveHint: false, openWorldHint: false, idempotentHint: true },
  get_contact: { readOnlyHint: true, destructiveHint: false, openWorldHint: false, idempotentHint: true },
  get_contact_timeline: { readOnlyHint: true, destructiveHint: false, openWorldHint: false, idempotentHint: true },
  list_segments: { readOnlyHint: true, destructiveHint: false, openWorldHint: false, idempotentHint: true },
  get_segment: { readOnlyHint: true, destructiveHint: false, openWorldHint: false, idempotentHint: true },
  estimate_segment_size: { readOnlyHint: true, destructiveHint: false, openWorldHint: false, idempotentHint: true },
  get_campaign_status: { readOnlyHint: true, destructiveHint: false, openWorldHint: false, idempotentHint: true },
  create_contact: { readOnlyHint: false, destructiveHint: false, openWorldHint: false, idempotentHint: false },
  upsert_contact: { readOnlyHint: false, destructiveHint: true, openWorldHint: false, idempotentHint: true },
  update_contact: { readOnlyHint: false, destructiveHint: true, openWorldHint: false, idempotentHint: true },
  log_outbound_email: { readOnlyHint: false, destructiveHint: false, openWorldHint: false, idempotentHint: true },
  create_campaign_draft: { readOnlyHint: false, destructiveHint: false, openWorldHint: false, idempotentHint: false }
};

export function oauthScopesForTool(toolName: string): McpOAuthScope[] {
  const scope = MCP_TOOL_SCOPE_BY_NAME[toolName];
  return scope ? [scope] : [];
}

const regionCodeSchema = z.enum(["eu", "uk", "us"]);
type RegionCode = z.infer<typeof regionCodeSchema>;

/** Opaque codes and refresh tokens carry the owning region so the gateway can route without a lookup. */
export function prefixOpaqueTokenWithRegion(region: RegionCode, token: string): string {
  return `${region}.${token}`;
}

export function parseRegionPrefixedToken(value: string): { region: RegionCode; token: string } | null {
  const dot = value.indexOf(".");
  if (dot <= 0) return null;
  const region = regionCodeSchema.safeParse(value.slice(0, dot));
  const token = value.slice(dot + 1);
  if (!region.success || !token) return null;
  return { region: region.data, token };
}

/** `aud` of the gateway-signed consent request JWT presented to a regional API. */
export function mcpConsentAudience(region: RegionCode): string {
  return `twiniti-loop-mcp-consent:${region}`;
}

/** `aud` of the gateway-signed assertion JWT presented to a regional API's internal MCP route. */
export function mcpAssertionAudience(region: RegionCode): string {
  return `twiniti-loop-mcp:${region}`;
}

export const mcpConsentRequestClaimsSchema = z.object({
  client_id: z.string().min(1).max(512),
  client_name: z.string().max(200).optional(),
  redirect_uri: z.string().url().max(2048),
  redirect_uris: z.array(z.string().url().max(2048)).max(20).optional(),
  scope: z.string().max(1024).default(""),
  state: z.string().max(2048).optional(),
  code_challenge: z.string().min(43).max(128),
  code_challenge_method: z.literal("S256").default("S256"),
  resource: z.string().url().max(2048)
});
export type McpConsentRequestClaims = z.infer<typeof mcpConsentRequestClaimsSchema>;

export const mcpGatewayAssertionClaimsSchema = z.object({
  gid: z.string().uuid(),
  scope: z.string().max(1024).default("")
});
export type McpGatewayAssertionClaims = z.infer<typeof mcpGatewayAssertionClaimsSchema>;
