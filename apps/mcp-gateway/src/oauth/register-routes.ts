import type { FastifyInstance, FastifyRequest } from "fastify";
import { parse as parseQueryString } from "node:querystring";
import {
  intersectScopes,
  MCP_OAUTH_SCOPES_SUPPORTED,
  mcpConsentAudience,
  parseScopeList,
  type RegionCode
} from "@twiniti/contracts";
import type { GatewayEnv } from "../env.js";
import { wwwAuthenticateBearer } from "./challenge.js";
import { resolveOAuthClient, registerDynamicClient } from "./client-registry.js";
import { authorizationServerMetadata, protectedResourceMetadata } from "./metadata.js";
import { signGatewayJwt } from "./keys.js";
import { postInternalRegional, regionFromOpaqueValue } from "./regional-client.js";

function oauthAuthorizeError(env: GatewayEnv, redirectUri: string | undefined, state: string | undefined, error: string, description: string) {
  if (!redirectUri) {
    return { status: 400, body: { error, error_description: description, iss: env.MCP_OAUTH_ISSUER } };
  }
  const url = new URL(redirectUri);
  url.searchParams.set("error", error);
  url.searchParams.set("error_description", description);
  url.searchParams.set("iss", env.MCP_OAUTH_ISSUER);
  if (state) url.searchParams.set("state", state);
  return { status: 302, redirect: url.toString() };
}

function consentAudiences(): string[] {
  return (["us", "eu", "uk"] as RegionCode[]).map((region) => mcpConsentAudience(region));
}

function parseOAuthFormBody(request: FastifyRequest): Record<string, string | undefined> {
  const raw = request.body;
  if (typeof raw === "string") {
    return parseQueryString(raw) as Record<string, string | undefined>;
  }
  if (Buffer.isBuffer(raw)) {
    return parseQueryString(raw.toString("utf8")) as Record<string, string | undefined>;
  }
  return (raw ?? {}) as Record<string, string | undefined>;
}

export function registerOAuthRoutes(app: FastifyInstance, env: GatewayEnv) {
  if (!app.hasContentTypeParser("application/x-www-form-urlencoded")) {
    app.addContentTypeParser("application/x-www-form-urlencoded", { parseAs: "string" }, (_request, body, done) => {
      done(null, body);
    });
  }
  app.get("/.well-known/oauth-protected-resource", async (_request, reply) => {
    return reply.send(protectedResourceMetadata(env));
  });

  app.get("/.well-known/oauth-authorization-server", async (_request, reply) => {
    return reply.send(authorizationServerMetadata(env));
  });

  app.get("/.well-known/jwks.json", async (_request, reply) => {
    const { gatewayJwksDocument } = await import("./keys.js");
    return reply.send(await gatewayJwksDocument(env));
  });

  app.get("/.well-known/openai-apps-challenge", async (_request, reply) => {
    if (!env.OPENAI_APPS_CHALLENGE_TOKEN) return reply.code(404).send();
    return reply.type("text/plain").send(env.OPENAI_APPS_CHALLENGE_TOKEN);
  });

  app.post("/register", async (request, reply) => {
    const body = request.body as {
      redirect_uris?: string[];
      client_name?: string;
      token_endpoint_auth_method?: string;
    };
    if (
      body.token_endpoint_auth_method !== undefined
      && body.token_endpoint_auth_method !== "none"
    ) {
      return reply.code(400).send({
        error: "invalid_client_metadata",
        error_description: "token_endpoint_auth_method must be none"
      });
    }
    if (!Array.isArray(body.redirect_uris)) {
      return reply.code(400).send({ error: "invalid_redirect_uri" });
    }
    try {
      return reply.code(201).send(await registerDynamicClient(env, {
        redirect_uris: body.redirect_uris,
        client_name: body.client_name
      }));
    } catch (error) {
      return reply.code(400).send({ error: "invalid_client_metadata", error_description: error instanceof Error ? error.message : "invalid" });
    }
  });

  app.get("/authorize", async (request, reply) => {
    const query = request.query as Record<string, string | undefined>;
    const redirectUri = query.redirect_uri;
    const state = query.state;
    const clientId = query.client_id;
    const resource = query.resource;
    const codeChallenge = query.code_challenge;
    const codeChallengeMethod = query.code_challenge_method ?? "S256";
    const scopeRaw = query.scope ?? "";

    const deny = (error: string, description: string) =>
      reply.code(400).send({ error, error_description: description, iss: env.MCP_OAUTH_ISSUER });

    const fail = (error: string, description: string) => {
      const result = oauthAuthorizeError(env, redirectUri, state, error, description);
      if ("redirect" in result && result.redirect) {
        return reply.redirect(result.redirect);
      }
      return reply.code(result.status).send(result.body);
    };

    if (!clientId || !redirectUri) return deny("invalid_request", "client_id and redirect_uri are required");
    if (!codeChallenge) return deny("invalid_request", "code_challenge is required");

    const client = await resolveOAuthClient(env, clientId);
    if (!client) return deny("invalid_client", "Unknown client_id");
    if (!client.redirectUris.includes(redirectUri)) {
      return deny("invalid_client", "redirect_uri is not registered for this client");
    }

    if (query.response_type !== "code") return fail("unsupported_response_type", "Only code response type is supported");
    if (codeChallengeMethod !== "S256") return fail("invalid_request", "PKCE S256 is required");
    if (resource !== env.MCP_OAUTH_RESOURCE) return fail("invalid_target", "resource does not match this MCP server");

    const requestedScopes = parseScopeList(scopeRaw);
    const scopes = requestedScopes.length > 0
      ? intersectScopes(requestedScopes, MCP_OAUTH_SCOPES_SUPPORTED)
      : [...MCP_OAUTH_SCOPES_SUPPORTED];
    if (scopes.length === 0) return fail("invalid_scope", "No supported scopes requested");

    const requestJwt = await signGatewayJwt(
      env,
      {
        client_id: client.clientId,
        client_name: client.clientName,
        redirect_uri: redirectUri,
        redirect_uris: client.redirectUris,
        scope: scopes.join(" "),
        state,
        code_challenge: codeChallenge,
        code_challenge_method: "S256",
        resource
      },
      { audience: consentAudiences(), expiresInSeconds: env.MCP_OAUTH_CONSENT_REQUEST_TTL_SECONDS }
    );

    const consentUrl = new URL(env.MCP_OAUTH_CONSENT_URL);
    consentUrl.searchParams.set("request", requestJwt);
    return reply.redirect(consentUrl.toString());
  });

  app.post("/token", async (request, reply) => {
    const body = parseOAuthFormBody(request);
    const grantType = body.grant_type;
    if (grantType === "authorization_code") {
      const region = body.code ? regionFromOpaqueValue(body.code) : null;
      if (!region) return reply.code(400).send({ error: "invalid_grant" });
      const response = await postInternalRegional(env, region, "/internal/mcp-gateway/oauth/code-exchange", {
        code: body.code,
        code_verifier: body.code_verifier,
        redirect_uri: body.redirect_uri,
        client_id: body.client_id,
        resource: body.resource ?? env.MCP_OAUTH_RESOURCE
      });
      const payload = (await response.json()) as {
        grantId?: string;
        scopes?: string[];
        refreshToken?: string;
        region?: RegionCode;
        error?: string;
      };
      if (!response.ok) return reply.code(400).send(payload);
      if (!payload.grantId || !payload.scopes || !payload.refreshToken) {
        return reply.code(400).send({ error: "invalid_grant" });
      }
      const accessToken = await signGatewayJwt(
        env,
        {
          sub: payload.grantId,
          client_id: body.client_id,
          scope: payload.scopes.join(" "),
          region: payload.region ?? region
        },
        { audience: env.MCP_OAUTH_RESOURCE, expiresInSeconds: env.MCP_OAUTH_ACCESS_TOKEN_TTL_SECONDS }
      );
      return reply.send({
        access_token: accessToken,
        token_type: "Bearer",
        expires_in: env.MCP_OAUTH_ACCESS_TOKEN_TTL_SECONDS,
        refresh_token: payload.refreshToken,
        scope: payload.scopes.join(" ")
      });
    }
    if (grantType === "refresh_token") {
      const refreshToken = body.refresh_token;
      const region = refreshToken ? regionFromOpaqueValue(refreshToken) : null;
      if (!region) return reply.code(400).send({ error: "invalid_grant" });
      const response = await postInternalRegional(env, region, "/internal/mcp-gateway/oauth/refresh", {
        refresh_token: refreshToken,
        client_id: body.client_id,
        resource: body.resource ?? env.MCP_OAUTH_RESOURCE
      });
      const payload = (await response.json()) as {
        grantId?: string;
        scopes?: string[];
        refreshToken?: string;
        region?: RegionCode;
      };
      if (!response.ok) return reply.code(400).send(payload);
      if (!payload.grantId || !payload.scopes || !payload.refreshToken) {
        return reply.code(400).send({ error: "invalid_grant" });
      }
      const accessToken = await signGatewayJwt(
        env,
        {
          sub: payload.grantId,
          client_id: body.client_id,
          scope: payload.scopes.join(" "),
          region: payload.region ?? region
        },
        { audience: env.MCP_OAUTH_RESOURCE, expiresInSeconds: env.MCP_OAUTH_ACCESS_TOKEN_TTL_SECONDS }
      );
      return reply.send({
        access_token: accessToken,
        token_type: "Bearer",
        expires_in: env.MCP_OAUTH_ACCESS_TOKEN_TTL_SECONDS,
        refresh_token: payload.refreshToken,
        scope: payload.scopes.join(" ")
      });
    }
    return reply.code(400).send({ error: "unsupported_grant_type" });
  });

  app.post("/revoke", async (request, reply) => {
    const body = parseOAuthFormBody(request);
    const token = body.token;
    if (!token) return reply.code(400).send({ error: "invalid_request" });
    const { looksLikeGatewayAccessToken, verifyGatewayAccessToken } = await import("./keys.js");
    try {
      if (looksLikeGatewayAccessToken(token)) {
        const payload = await verifyGatewayAccessToken(env, token);
        const region = String(payload.region ?? "us") as RegionCode;
        if (payload.sub) {
          await postInternalRegional(env, region, "/internal/mcp-gateway/oauth/revoke-grant", {
            grantId: payload.sub
          });
        }
      } else {
        const region = regionFromOpaqueValue(token);
        if (region) {
          await postInternalRegional(env, region, "/internal/mcp-gateway/oauth/revoke-grant", {
            refreshToken: token
          });
        }
      }
    } catch {
      // RFC 7009: respond 200 even when the token is unknown.
    }
    return reply.code(200).send();
  });
}