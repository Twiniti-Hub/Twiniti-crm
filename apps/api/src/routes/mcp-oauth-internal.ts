import { createHash, timingSafeEqual } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { normalizeRole, type AuthActor } from "@twiniti/auth";
import type { AppEnv } from "@twiniti/config";
import {
  intersectScopes,
  mcpAssertionAudience,
  mcpGatewayAssertionClaimsSchema,
  parseRegionPrefixedToken,
  parseScopeList,
  prefixOpaqueTokenWithRegion,
  scopesForMemberRole,
  type McpOAuthScope,
  type RegionCode
} from "@twiniti/contracts";
import {
  generateOpaqueToken,
  hashOpaqueToken,
  scopesFromJson,
  type Db,
  type DbPool
} from "@twiniti/db";
import { serveMcpRequest } from "../mcp.js";
import { createGatewayJwtVerifier, type GatewayJwtVerifier } from "../mcp-gateway-jwt.js";
import { createMcpOauthStore, type McpOauthStore, type OauthGrantRow } from "../mcp-oauth-store.js";
import { internalSecretMatches } from "./mcp-gateway-internal.js";

export const MCP_OAUTH_REFRESH_IDLE_MS = 30 * 24 * 60 * 60 * 1000;
export const MCP_OAUTH_REFRESH_ABSOLUTE_MS = 90 * 24 * 60 * 60 * 1000;
export const MCP_GATEWAY_ASSERTION_HEADER = "x-mcp-gateway-assertion";

const codeExchangeBodySchema = z.object({
  code: z.string().min(1).max(512),
  code_verifier: z.string().min(43).max(128),
  redirect_uri: z.string().min(1).max(2048),
  client_id: z.string().min(1).max(512),
  resource: z.string().min(1).max(2048)
});

const refreshBodySchema = z.object({
  refresh_token: z.string().min(1).max(512),
  client_id: z.string().min(1).max(512),
  resource: z.string().min(1).max(2048).optional()
});

const revokeGrantBodySchema = z
  .object({
    grantId: z.string().uuid().optional(),
    refreshToken: z.string().min(1).max(512).optional()
  })
  .refine((value) => Boolean(value.grantId || value.refreshToken), { message: "grantId or refreshToken required" });

export type McpOauthInternalDeps = {
  store?: McpOauthStore;
  verifier?: GatewayJwtVerifier | null;
  serveMcp?: typeof serveMcpRequest;
  now?: () => Date;
};

export function pkceS256Challenge(verifier: string): string {
  return createHash("sha256").update(verifier).digest("base64url");
}

function constantTimeEqual(a: string, b: string): boolean {
  const left = createHash("sha256").update(a).digest();
  const right = createHash("sha256").update(b).digest();
  return timingSafeEqual(left, right);
}

/** Opaque authorization codes and refresh tokens are `<region>.<random>`; only the full string's hash is stored. */
export function issueRegionalOpaqueToken(region: RegionCode): { token: string; hash: string } {
  const token = prefixOpaqueTokenWithRegion(region, generateOpaqueToken());
  return { token, hash: hashOpaqueToken(token) };
}

function oauthError(reply: FastifyReply, status: number, error: string, description: string) {
  return reply.code(status).send({ error, error_description: description });
}

function authorizeInternal(request: FastifyRequest, reply: FastifyReply, env: AppEnv): boolean {
  if (!env.MCP_GATEWAY_INTERNAL_SECRET) {
    void reply.code(404).send();
    return false;
  }
  if (!internalSecretMatches(request.headers.authorization, env.MCP_GATEWAY_INTERNAL_SECRET)) {
    void reply.code(401).send();
    return false;
  }
  return true;
}

/** Scopes still usable today: the grant intersected with the member's current role cap. */
function effectiveGrantScopes(grantScopes: readonly string[], role: string | undefined): McpOAuthScope[] {
  return intersectScopes(grantScopes, scopesForMemberRole(normalizeRole(role) ?? "member"));
}

export function buildDelegatedActor(
  grant: OauthGrantRow,
  membership: { id: string; role: string; email: string | null; displayName: string | null },
  scopes: McpOAuthScope[]
): AuthActor {
  return {
    type: "delegated",
    id: membership.id,
    organizationId: grant.organizationId,
    role: normalizeRole(membership.role) ?? "member",
    scopes,
    email: membership.email,
    displayName: membership.displayName,
    hexclaveSubject: grant.hexclaveSubject,
    isSuperAdmin: false
  };
}

async function mintRefreshToken(
  store: McpOauthStore,
  region: RegionCode,
  grantId: string,
  now: Date,
  absoluteExpiresAt: Date,
  rotatedFromId?: string
) {
  const { token, hash } = issueRegionalOpaqueToken(region);
  const idleExpiry = new Date(now.getTime() + MCP_OAUTH_REFRESH_IDLE_MS);
  await store.insertRefreshToken({
    grantId,
    tokenHash: hash,
    expiresAt: idleExpiry < absoluteExpiresAt ? idleExpiry : absoluteExpiresAt,
    absoluteExpiresAt,
    rotatedFromId: rotatedFromId ?? null
  });
  return token;
}

export function registerMcpOauthInternalRoutes(
  app: FastifyInstance,
  db: Db,
  env: AppEnv,
  pool: DbPool,
  deps: McpOauthInternalDeps = {}
) {
  const store = deps.store ?? createMcpOauthStore(db);
  const verifier = deps.verifier === undefined ? createGatewayJwtVerifier(env) : deps.verifier;
  const serveMcp = deps.serveMcp ?? serveMcpRequest;
  const now = deps.now ?? (() => new Date());
  const region = env.REGION_CODE;

  app.post("/internal/mcp-gateway/oauth/code-exchange", async (request, reply) => {
    if (!authorizeInternal(request, reply, env)) return reply;
    const parsed = codeExchangeBodySchema.safeParse(request.body);
    if (!parsed.success) return oauthError(reply, 400, "invalid_request", "Invalid token request");
    const body = parsed.data;

    const invalidGrant = () => oauthError(reply, 400, "invalid_grant", "Authorization code is invalid or expired");
    if (parseRegionPrefixedToken(body.code)?.region !== region) return invalidGrant();

    const issuedAt = now();
    const codeRow = await store.consumeCode(hashOpaqueToken(body.code), issuedAt);
    if (!codeRow) return invalidGrant();

    const grant = await store.getGrant(codeRow.grantId);
    if (!grant || grant.revokedAt) return invalidGrant();

    // The code is spent; any binding mismatch means it was presented by someone other than the
    // authorized client, so the grant it minted is revoked rather than left usable.
    const bindingMatches = constantTimeEqual(grant.clientId, body.client_id)
      && constantTimeEqual(codeRow.redirectUri, body.redirect_uri)
      && constantTimeEqual(codeRow.resource, body.resource)
      && constantTimeEqual(codeRow.codeChallenge, pkceS256Challenge(body.code_verifier));
    if (!bindingMatches) {
      await store.revokeGrant(grant.id);
      return invalidGrant();
    }

    const membership = await store.findActiveMembership(grant.hexclaveSubject, grant.organizationId);
    if (!membership) {
      await store.revokeGrant(grant.id);
      return invalidGrant();
    }

    const scopes = effectiveGrantScopes(scopesFromJson(codeRow.scopes), membership.role);
    if (scopes.length === 0) {
      await store.revokeGrant(grant.id);
      return oauthError(reply, 400, "invalid_scope", "No granted scope is currently permitted");
    }

    const refreshToken = await mintRefreshToken(
      store,
      region,
      grant.id,
      issuedAt,
      new Date(issuedAt.getTime() + MCP_OAUTH_REFRESH_ABSOLUTE_MS)
    );
    return reply.code(200).send({ grantId: grant.id, scopes, refreshToken, region });
  });

  app.post("/internal/mcp-gateway/oauth/refresh", async (request, reply) => {
    if (!authorizeInternal(request, reply, env)) return reply;
    const parsed = refreshBodySchema.safeParse(request.body);
    if (!parsed.success) return oauthError(reply, 400, "invalid_request", "Invalid refresh request");
    const body = parsed.data;

    const invalidGrant = () => oauthError(reply, 400, "invalid_grant", "Refresh token is invalid or expired");
    if (parseRegionPrefixedToken(body.refresh_token)?.region !== region) return invalidGrant();

    const issuedAt = now();
    const tokenRow = await store.findRefreshToken(hashOpaqueToken(body.refresh_token));
    if (!tokenRow) return invalidGrant();

    // A rotated or revoked token coming back means it leaked or a client lost its newer token.
    // Either way the whole grant is revoked so a thief cannot keep refreshing.
    if (tokenRow.revokedAt) {
      await store.revokeGrant(tokenRow.grantId);
      return invalidGrant();
    }

    const grant = await store.getGrant(tokenRow.grantId);
    if (!grant || grant.revokedAt || !constantTimeEqual(grant.clientId, body.client_id)) return invalidGrant();
    if (tokenRow.expiresAt <= issuedAt || tokenRow.absoluteExpiresAt <= issuedAt) return invalidGrant();

    const membership = await store.findActiveMembership(grant.hexclaveSubject, grant.organizationId);
    if (!membership) {
      await store.revokeGrant(grant.id);
      return invalidGrant();
    }
    const scopes = effectiveGrantScopes(scopesFromJson(grant.scopes), membership.role);
    if (scopes.length === 0) return oauthError(reply, 400, "invalid_scope", "No granted scope is currently permitted");

    if (!(await store.revokeRefreshToken(tokenRow.id))) {
      await store.revokeGrant(grant.id);
      return invalidGrant();
    }

    const refreshToken = await mintRefreshToken(
      store,
      region,
      grant.id,
      issuedAt,
      tokenRow.absoluteExpiresAt,
      tokenRow.id
    );
    return reply.code(200).send({ grantId: grant.id, scopes, refreshToken, region });
  });

  app.post("/internal/mcp-gateway/oauth/revoke-grant", async (request, reply) => {
    if (!authorizeInternal(request, reply, env)) return reply;
    const parsed = revokeGrantBodySchema.safeParse(request.body);
    if (!parsed.success) return oauthError(reply, 400, "invalid_request", "grantId or refreshToken is required");
    if (parsed.data.grantId) {
      await store.revokeGrant(parsed.data.grantId);
    } else if (parsed.data.refreshToken) {
      if (parseRegionPrefixedToken(parsed.data.refreshToken)?.region !== region) {
        return reply.code(204).send();
      }
      const tokenRow = await store.findRefreshToken(hashOpaqueToken(parsed.data.refreshToken));
      if (tokenRow) await store.revokeGrant(tokenRow.grantId);
    }
    return reply.code(204).send();
  });

  app.post("/internal/mcp-gateway/mcp", async (request, reply) => {
    if (!authorizeInternal(request, reply, env)) return reply;
    if (!verifier) return reply.code(404).send();

    const assertionHeader = request.headers[MCP_GATEWAY_ASSERTION_HEADER];
    const assertion = typeof assertionHeader === "string" ? assertionHeader : undefined;
    const unauthorized = () => reply.code(401).send({
      jsonrpc: "2.0",
      id: null,
      error: { code: -32001, message: "Unauthorized" }
    });
    if (!assertion) return unauthorized();

    let claims: z.infer<typeof mcpGatewayAssertionClaimsSchema>;
    try {
      const payload = await verifier(assertion, mcpAssertionAudience(region));
      const parsedClaims = mcpGatewayAssertionClaimsSchema.safeParse(payload);
      if (!parsedClaims.success) return unauthorized();
      claims = parsedClaims.data;
    } catch {
      return unauthorized();
    }

    const grant = await store.getGrant(claims.gid);
    if (!grant || grant.revokedAt) return unauthorized();
    const membership = await store.findActiveMembership(grant.hexclaveSubject, grant.organizationId);
    if (!membership) return unauthorized();

    const billingStatus = (await store.getBillingStatus(grant.organizationId)) ?? "pending";
    if (!["active", "trialing"].includes(billingStatus)) {
      return reply.code(402).send({
        jsonrpc: "2.0",
        id: null,
        error: { code: -32002, message: "Organization billing is required" }
      });
    }

    // Authority is the narrowest of: what the user granted, what the gateway token carries, and what
    // the member's role allows right now. The client's OAuth token never reaches this process.
    const scopes = intersectScopes(
      intersectScopes(scopesFromJson(grant.scopes), parseScopeList(claims.scope)),
      scopesForMemberRole(normalizeRole(membership.role) ?? "member")
    );
    const actor = buildDelegatedActor(grant, membership, scopes);
    request.actor = actor;
    await serveMcp(request, reply, db, pool, actor);
  });
}
