import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { assertVerifiedPrimaryEmail, normalizeRole } from "@twiniti/auth";
import type { AppEnv } from "@twiniti/config";
import {
  intersectScopes,
  MCP_OAUTH_READ_SCOPES,
  mcpConsentAudience,
  mcpConsentRequestClaimsSchema,
  parseScopeList,
  scopesForMemberRole
} from "@twiniti/contracts";
import { scopesFromJson, type Db } from "@twiniti/db";
import { audit as writeAuditEvent, requireActor, sendError } from "../auth-hook.js";
import { createGatewayJwtVerifier, type GatewayJwtVerifier } from "../mcp-gateway-jwt.js";
import { createMcpOauthStore, type McpOauthStore } from "../mcp-oauth-store.js";
import { regionalAppBaseUrl } from "../regional-app-url.js";
import { issueRegionalOpaqueToken } from "./mcp-oauth-internal.js";

export const MCP_OAUTH_CODE_TTL_MS = 60 * 1000;

const approveBodySchema = z.object({
  request: z.string().min(1).max(8192),
  scopes: z.array(z.string()).max(32).optional()
});

const grantIdParamsSchema = z.object({ grantId: z.string().uuid() });

export type McpOauthConsentDeps = {
  store?: McpOauthStore;
  verifier?: GatewayJwtVerifier | null;
  audit?: typeof writeAuditEvent;
  now?: () => Date;
};

function httpError(
  statusCode: number,
  message: string,
  errorCode?: string,
  details?: Record<string, unknown>
) {
  return Object.assign(new Error(message), {
    statusCode,
    ...(errorCode ? { errorCode } : {}),
    ...(details ? { errorDetails: details } : {})
  });
}

export function registerMcpOauthConsentRoutes(
  app: FastifyInstance,
  db: Db,
  env: AppEnv,
  deps: McpOauthConsentDeps = {}
) {
  const store = deps.store ?? createMcpOauthStore(db);
  const verifier = deps.verifier === undefined ? createGatewayJwtVerifier(env) : deps.verifier;
  const now = deps.now ?? (() => new Date());
  const audit = deps.audit ?? writeAuditEvent;

  app.post("/api/v1/mcp-oauth/consent/approve", async (request, reply) => {
    try {
      const issuer = env.MCP_GATEWAY_OAUTH_ISSUER;
      if (!verifier || !issuer) {
        throw httpError(503, "Connected apps are not configured for this region", "oauth_not_configured");
      }
      const actor = requireActor(request);
      if (actor.type !== "user") throw httpError(403, "Only signed-in users can approve connected apps");
      assertVerifiedPrimaryEmail(actor);
      if (!actor.organizationId || !actor.hexclaveSubject) throw httpError(403, "Company setup required");

      const body = approveBodySchema.parse(request.body);
      let claims;
      try {
        const payload = await verifier(body.request, mcpConsentAudience(env.REGION_CODE));
        claims = mcpConsentRequestClaimsSchema.parse(payload);
      } catch {
        throw httpError(400, "Consent request is invalid or expired", "invalid_consent_request");
      }

      const registeredRedirects = claims.redirect_uris ?? [claims.redirect_uri];
      if (!registeredRedirects.includes(claims.redirect_uri)) {
        throw httpError(400, "redirect_uri is not registered for this client", "invalid_consent_request");
      }

      // Authorization is the live membership row, never the session's claimed workspace alone.
      const membership = await store.findActiveMembership(actor.hexclaveSubject, actor.organizationId);
      if (!membership) throw httpError(403, "Active workspace membership required");

      const homeRegion = await store.getOrganizationResidencyRegion(actor.organizationId);
      if (!homeRegion) throw httpError(404, "Workspace not found");
      if (homeRegion !== env.REGION_CODE) {
        const regionalApiBase = regionalAppBaseUrl(env, homeRegion);
        throw httpError(
          403,
          "Approve this connection on your workspace home region API",
          "wrong_home_region",
          regionalApiBase ? { homeRegion, regionalApiBase } : { homeRegion }
        );
      }

      const requested = parseScopeList(claims.scope);
      if (requested.length === 0 && claims.scope.trim()) {
        throw httpError(400, "None of the requested scopes are supported", "invalid_scope");
      }
      const clientScopes = requested.length > 0 ? requested : [...MCP_OAUTH_READ_SCOPES];
      // The user may only narrow what the client asked for, and the role cap bounds the result.
      const approved = body.scopes ? intersectScopes(clientScopes, body.scopes) : clientScopes;
      const granted = intersectScopes(approved, scopesForMemberRole(normalizeRole(membership.role) ?? "member"));
      if (granted.length === 0) throw httpError(400, "No requested scope can be granted to this member", "invalid_scope");

      const grant = await store.insertGrant({
        organizationId: actor.organizationId,
        hexclaveSubject: actor.hexclaveSubject,
        clientId: claims.client_id,
        clientName: claims.client_name ?? null,
        redirectUris: registeredRedirects,
        scopes: granted
      });

      const code = issueRegionalOpaqueToken(homeRegion);
      await store.insertCode({
        grantId: grant.id,
        codeHash: code.hash,
        codeChallenge: claims.code_challenge,
        redirectUri: claims.redirect_uri,
        resource: claims.resource,
        scopes: granted,
        expiresAt: new Date(now().getTime() + MCP_OAUTH_CODE_TTL_MS)
      });

      await audit(db, actor, "mcp_oauth.consent_approved", "mcp_oauth_grant", grant.id, {
        clientId: claims.client_id,
        scopes: granted
      });

      const redirect = new URL(claims.redirect_uri);
      redirect.searchParams.set("code", code.token);
      if (claims.state !== undefined) redirect.searchParams.set("state", claims.state);
      redirect.searchParams.set("iss", issuer);
      return { data: { redirectUrl: redirect.toString(), grantId: grant.id, scopes: granted } };
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.get("/api/v1/mcp-oauth/connected-apps", async (request, reply) => {
    try {
      const actor = requireActor(request);
      if (actor.type !== "user") throw httpError(403, "Only signed-in users can list connected apps");
      if (!actor.hexclaveSubject) throw httpError(403, "Company setup required");
      const grants = await store.listGrants(actor.hexclaveSubject, actor.organizationId ?? undefined);
      return {
        data: grants.map((grant) => ({
          id: grant.id,
          organizationId: grant.organizationId,
          clientId: grant.clientId,
          clientName: grant.clientName,
          scopes: scopesFromJson(grant.scopes),
          createdAt: grant.createdAt,
          updatedAt: grant.updatedAt
        }))
      };
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.post("/api/v1/mcp-oauth/connected-apps/:grantId/revoke", async (request, reply) => {
    try {
      const actor = requireActor(request);
      if (actor.type !== "user") throw httpError(403, "Only signed-in users can revoke connected apps");
      if (!actor.hexclaveSubject) throw httpError(403, "Company setup required");
      const { grantId } = grantIdParamsSchema.parse(request.params);

      const grant = await store.getGrant(grantId);
      if (!grant || grant.hexclaveSubject !== actor.hexclaveSubject) throw httpError(404, "Connected app not found");
      if (!grant.revokedAt) {
        await store.revokeGrant(grant.id);
        if (grant.organizationId === actor.organizationId) {
          await audit(db, actor, "mcp_oauth.grant_revoked", "mcp_oauth_grant", grant.id, { clientId: grant.clientId });
        }
      }
      return { data: { id: grant.id, revoked: true } };
    } catch (error) {
      return sendError(reply, error);
    }
  });
}
