import assert from "node:assert/strict";
import Fastify, { type FastifyInstance } from "fastify";
import { afterEach, describe, it } from "node:test";
import type { AuthActor } from "@twiniti/auth";
import type { AppEnv } from "@twiniti/config";
import { mcpAssertionAudience, mcpConsentAudience } from "@twiniti/contracts";
import { createGatewayJwtVerifier } from "../mcp-gateway-jwt.js";
import { registerMcpOauthConsentRoutes } from "../routes/mcp-oauth-consent.js";
import {
  MCP_GATEWAY_ASSERTION_HEADER,
  pkceS256Challenge,
  registerMcpOauthInternalRoutes
} from "../routes/mcp-oauth-internal.js";
import { createMemoryStore, createSigner, ISSUER, memberOf, ORG_ID, SUBJECT } from "./mcp-oauth-fixtures.js";

const internalSecret = "test-internal-secret-16";
const auth = { authorization: `Bearer ${internalSecret}` };
const REDIRECT = "https://client.example/callback";
const RESOURCE = "https://mcp.twiniti.test/mcp";
const CLIENT = "client-abc";
const VERIFIER = "v".repeat(64);

const env = {
  REGION_CODE: "us",
  MCP_GATEWAY_INTERNAL_SECRET: internalSecret,
  MCP_GATEWAY_OAUTH_ISSUER: ISSUER,
  MCP_GATEWAY_OAUTH_JWKS_URL: "https://mcp.twiniti.test/jwks.json"
} as AppEnv;

const userActor: AuthActor = {
  type: "user",
  id: "membership-1",
  organizationId: ORG_ID,
  hexclaveSubject: SUBJECT,
  role: "member",
  primaryEmailVerified: true
};

type ServedActor = { actor: AuthActor };

async function setup(options: { actor?: AuthActor } = {}) {
  const signer = await createSigner();
  const verifier = createGatewayJwtVerifier(env, signer.keyResolver);
  const store = createMemoryStore();
  store.memberships.push(memberOf("member"));
  const served: ServedActor[] = [];
  const app = Fastify();
  app.addHook("preHandler", async (request) => {
    request.actor = options.actor ?? userActor;
  });
  registerMcpOauthConsentRoutes(app, {} as never, env, { store, verifier, audit: async () => undefined });
  registerMcpOauthInternalRoutes(app, {} as never, env, {} as never, {
    store,
    verifier,
    serveMcp: async (_request, reply, _db, _pool, actor) => {
      served.push({ actor });
      await reply.code(200).send({ ok: true });
    }
  });
  await app.ready();
  return { app, store, signer, served };
}

async function approve(
  ctx: Awaited<ReturnType<typeof setup>>,
  claims: Record<string, unknown> = {},
  body: Record<string, unknown> = {}
) {
  const request = await ctx.signer.sign(
    {
      client_id: CLIENT,
      client_name: "Claude",
      redirect_uri: REDIRECT,
      scope: "contacts:read segments:read contacts:update",
      state: "xyz",
      code_challenge: pkceS256Challenge(VERIFIER),
      code_challenge_method: "S256",
      resource: RESOURCE,
      ...claims
    },
    { audience: mcpConsentAudience("us") }
  );
  return ctx.app.inject({
    method: "POST",
    url: "/api/v1/mcp-oauth/consent/approve",
    payload: { request, ...body }
  });
}

function exchange(app: FastifyInstance, payload: Record<string, unknown>, headers: Record<string, string> = auth) {
  return app.inject({ method: "POST", url: "/internal/mcp-gateway/oauth/code-exchange", headers, payload });
}

function refresh(app: FastifyInstance, refreshToken: string) {
  return app.inject({
    method: "POST",
    url: "/internal/mcp-gateway/oauth/refresh",
    headers: auth,
    payload: { refresh_token: refreshToken, client_id: CLIENT }
  });
}

async function authorizedCode(ctx: Awaited<ReturnType<typeof setup>>) {
  const response = await approve(ctx);
  assert.equal(response.statusCode, 200, response.body);
  const url = new URL(response.json().data.redirectUrl);
  return { code: url.searchParams.get("code") as string, url, grantId: response.json().data.grantId as string };
}

function exchangePayload(code: string, overrides: Record<string, unknown> = {}) {
  return {
    code,
    code_verifier: VERIFIER,
    redirect_uri: REDIRECT,
    client_id: CLIENT,
    resource: RESOURCE,
    ...overrides
  };
}

let open: FastifyInstance | undefined;
afterEach(async () => {
  await open?.close();
  open = undefined;
});

describe("MCP OAuth consent approval", () => {
  it("issues an EU regional code when the workspace home region is EU", async () => {
    const euEnv = { ...env, REGION_CODE: "eu" } as AppEnv;
    const signer = await createSigner();
    const verifier = createGatewayJwtVerifier(euEnv, signer.keyResolver);
    const store = createMemoryStore();
    store.organizationResidencyRegion = "eu";
    store.memberships.push(memberOf("member"));
    const app = Fastify();
    app.addHook("preHandler", async (request) => {
      request.actor = userActor;
    });
    registerMcpOauthConsentRoutes(app, {} as never, euEnv, { store, verifier, audit: async () => undefined });
    await app.ready();
    open = app;
    const request = await signer.sign(
      {
        client_id: CLIENT,
        client_name: "Claude",
        redirect_uri: REDIRECT,
        scope: "contacts:read",
        state: "xyz",
        code_challenge: pkceS256Challenge(VERIFIER),
        code_challenge_method: "S256",
        resource: RESOURCE
      },
      { audience: mcpConsentAudience("eu") }
    );
    const response = await app.inject({
      method: "POST",
      url: "/api/v1/mcp-oauth/consent/approve",
      payload: { request }
    });
    assert.equal(response.statusCode, 200, response.body);
    const code = new URL(response.json().data.redirectUrl).searchParams.get("code") ?? "";
    assert.match(code, /^eu\./);
    await app.close();
    open = undefined;
  });

  it("rejects approval on a non-home regional API with a home-region re-post target", async () => {
    const ctx = await setup();
    open = ctx.app;
    ctx.store.organizationResidencyRegion = "eu";
    const usEnv = {
      ...env,
      REGIONAL_APP_URL: "https://api-us.example",
      REGIONAL_APP_URL_EU: "https://api-eu.example"
    } as AppEnv;
    const signer = await createSigner();
    const verifier = createGatewayJwtVerifier(usEnv, signer.keyResolver);
    const store = createMemoryStore();
    store.organizationResidencyRegion = "eu";
    store.memberships.push(memberOf("member"));
    const misrouted = Fastify();
    misrouted.addHook("preHandler", async (request) => {
      request.actor = userActor;
    });
    registerMcpOauthConsentRoutes(misrouted, {} as never, usEnv, {
      store,
      verifier,
      audit: async () => undefined
    });
    await misrouted.ready();
    const requestJwt = await signer.sign(
      {
        client_id: CLIENT,
        client_name: "Claude",
        redirect_uri: REDIRECT,
        scope: "contacts:read",
        state: "xyz",
        code_challenge: pkceS256Challenge(VERIFIER),
        code_challenge_method: "S256",
        resource: RESOURCE
      },
      { audience: mcpConsentAudience("us") }
    );
    const wrongRegion = await misrouted.inject({
      method: "POST",
      url: "/api/v1/mcp-oauth/consent/approve",
      payload: { request: requestJwt }
    });
    assert.equal(wrongRegion.statusCode, 403);
    assert.equal(wrongRegion.json().error.code, "wrong_home_region");
    assert.deepEqual(wrongRegion.json().error.details, {
      homeRegion: "eu",
      regionalApiBase: "https://api-eu.example"
    });

    const euEnv = { ...env, REGION_CODE: "eu", REGIONAL_APP_URL: "https://api-eu.example" } as AppEnv;
    const euVerifier = createGatewayJwtVerifier(euEnv, signer.keyResolver);
    const euApp = Fastify();
    euApp.addHook("preHandler", async (request) => {
      request.actor = userActor;
    });
    registerMcpOauthConsentRoutes(euApp, {} as never, euEnv, {
      store,
      verifier: euVerifier,
      audit: async () => undefined
    });
    await euApp.ready();
    const euRequest = await signer.sign(
      {
        client_id: CLIENT,
        client_name: "Claude",
        redirect_uri: REDIRECT,
        scope: "contacts:read",
        state: "xyz",
        code_challenge: pkceS256Challenge(VERIFIER),
        code_challenge_method: "S256",
        resource: RESOURCE
      },
      { audience: mcpConsentAudience("eu") }
    );
    const homeRegion = await euApp.inject({
      method: "POST",
      url: "/api/v1/mcp-oauth/consent/approve",
      payload: { request: euRequest }
    });
    assert.equal(homeRegion.statusCode, 200, homeRegion.body);
    await euApp.close();
    await misrouted.close();
  });

  it("returns a redirect with regional code, state and issuer for a verified request", async () => {
    const ctx = await setup();
    open = ctx.app;
    const { url, grantId } = await authorizedCode(ctx);
    assert.equal(url.origin + url.pathname, REDIRECT);
    assert.match(url.searchParams.get("code") ?? "", /^us\./);
    assert.equal(url.searchParams.get("state"), "xyz");
    assert.equal(url.searchParams.get("iss"), ISSUER);
    assert.deepEqual(ctx.store.grants.get(grantId)?.scopes, ["contacts:read", "segments:read", "contacts:update"]);
  });

  it("lets the user narrow but never widen the requested scopes", async () => {
    const ctx = await setup();
    open = ctx.app;
    const response = await approve(ctx, {}, { scopes: ["contacts:read", "campaigns:create"] });
    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.json().data.scopes, ["contacts:read"]);
  });

  it("rejects requests that are unsigned, expired, or for another audience", async () => {
    const ctx = await setup();
    open = ctx.app;
    const bad = [
      "not-a-jwt",
      await ctx.signer.sign({ client_id: CLIENT }, { audience: mcpConsentAudience("eu") }),
      await ctx.signer.sign({}, { audience: mcpConsentAudience("us"), expiresIn: "-1m" }),
      await ctx.signer.sign({}, { audience: mcpConsentAudience("us"), issuer: "https://evil.example" }),
      await ctx.signer.sign({}, { audience: mcpAssertionAudience("us") })
    ];
    for (const request of bad) {
      const response = await ctx.app.inject({
        method: "POST",
        url: "/api/v1/mcp-oauth/consent/approve",
        payload: { request }
      });
      assert.equal(response.statusCode, 400);
      assert.equal(response.json().error.code, "invalid_consent_request");
    }
    assert.equal(ctx.store.grants.size, 0);
  });

  it("requires an active membership and a user actor", async () => {
    const noMember = await setup();
    open = noMember.app;
    noMember.store.memberships.length = 0;
    assert.equal((await approve(noMember)).statusCode, 403);
    await noMember.app.close();

    const agent = await setup({ actor: { type: "agent", id: "a", organizationId: ORG_ID, scopes: ["*"] } });
    open = agent.app;
    assert.equal((await approve(agent)).statusCode, 403);
  });

  it("rejects a scope request the grant cannot satisfy", async () => {
    const ctx = await setup();
    open = ctx.app;
    const response = await approve(ctx, { scope: "admin:everything" }, { scopes: ["segments:read"] });
    assert.equal(response.statusCode, 400);
    assert.equal(response.json().error.code, "invalid_scope");
  });

  it("lists and revokes only the caller's connected apps", async () => {
    const ctx = await setup();
    open = ctx.app;
    const { grantId } = await authorizedCode(ctx);
    const other = await ctx.store.insertGrant({
      organizationId: ORG_ID,
      hexclaveSubject: "someone-else",
      clientId: "x",
      redirectUris: [],
      scopes: ["contacts:read"]
    });

    const list = await ctx.app.inject({ method: "GET", url: "/api/v1/mcp-oauth/connected-apps" });
    assert.deepEqual(list.json().data.map((row: { id: string }) => row.id), [grantId]);

    const denied = await ctx.app.inject({ method: "POST", url: `/api/v1/mcp-oauth/connected-apps/${other.id}/revoke` });
    assert.equal(denied.statusCode, 404);

    const ok = await ctx.app.inject({ method: "POST", url: `/api/v1/mcp-oauth/connected-apps/${grantId}/revoke` });
    assert.equal(ok.statusCode, 200);
    assert.ok(ctx.store.grants.get(grantId)?.revokedAt);
  });
});

describe("MCP OAuth internal code exchange and refresh", () => {
  it("is guarded by the internal secret", async () => {
    const ctx = await setup();
    open = ctx.app;
    assert.equal((await exchange(ctx.app, {}, {})).statusCode, 401);
    assert.equal((await exchange(ctx.app, {}, { authorization: "Bearer wrong-secret-value" })).statusCode, 401);
    assert.equal((await exchange(ctx.app, {})).statusCode, 400);
  });

  it("exchanges a code once for a regional refresh token and the granted scopes", async () => {
    const ctx = await setup();
    open = ctx.app;
    const { code, grantId } = await authorizedCode(ctx);
    const response = await exchange(ctx.app, exchangePayload(code));
    assert.equal(response.statusCode, 200, response.body);
    const body = response.json();
    assert.equal(body.grantId, grantId);
    assert.equal(body.region, "us");
    assert.match(body.refreshToken, /^us\./);
    assert.deepEqual(body.scopes, ["contacts:read", "segments:read", "contacts:update"]);

    const replay = await exchange(ctx.app, exchangePayload(code));
    assert.equal(replay.statusCode, 400);
    assert.equal(replay.json().error, "invalid_grant");
  });

  it("revokes the grant when the code is presented with a wrong binding", async () => {
    const mismatches: Record<string, unknown>[] = [
      { code_verifier: "w".repeat(64) },
      { redirect_uri: "https://attacker.example/cb" },
      { client_id: "other-client" },
      { resource: "https://other.example/mcp" }
    ];
    for (const mismatch of mismatches) {
      const ctx = await setup();
      const { code, grantId } = await authorizedCode(ctx);
      const response = await exchange(ctx.app, exchangePayload(code, mismatch));
      assert.equal(response.statusCode, 400, JSON.stringify(mismatch));
      assert.ok(ctx.store.grants.get(grantId)?.revokedAt, JSON.stringify(mismatch));
      await ctx.app.close();
    }
  });

  it("rejects codes from another region and lapsed memberships", async () => {
    const ctx = await setup();
    open = ctx.app;
    const { code } = await authorizedCode(ctx);
    const wrongRegion = await exchange(ctx.app, exchangePayload(code.replace(/^us\./, "eu.")));
    assert.equal(wrongRegion.statusCode, 400);

    ctx.store.memberships.length = 0;
    const lapsed = await exchange(ctx.app, exchangePayload(code));
    assert.equal(lapsed.statusCode, 400);
  });

  it("rotates refresh tokens and revokes the grant when an old token is reused", async () => {
    const ctx = await setup();
    open = ctx.app;
    const { code, grantId } = await authorizedCode(ctx);
    const first = (await exchange(ctx.app, exchangePayload(code))).json().refreshToken as string;

    const rotated = await refresh(ctx.app, first);
    assert.equal(rotated.statusCode, 200, rotated.body);
    const second = rotated.json().refreshToken as string;
    assert.notEqual(second, first);
    assert.match(second, /^us\./);

    const reuse = await refresh(ctx.app, first);
    assert.equal(reuse.statusCode, 400);
    assert.ok(ctx.store.grants.get(grantId)?.revokedAt);

    const afterReuse = await refresh(ctx.app, second);
    assert.equal(afterReuse.statusCode, 400);
  });

  it("does not rotate when another client presents the token", async () => {
    const ctx = await setup();
    open = ctx.app;
    const { code, grantId } = await authorizedCode(ctx);
    const token = (await exchange(ctx.app, exchangePayload(code))).json().refreshToken as string;
    const response = await ctx.app.inject({
      method: "POST",
      url: "/internal/mcp-gateway/oauth/refresh",
      headers: auth,
      payload: { refresh_token: token, client_id: "someone-else" }
    });
    assert.equal(response.statusCode, 400);
    assert.equal(ctx.store.grants.get(grantId)?.revokedAt, null);
    assert.equal((await refresh(ctx.app, token)).statusCode, 200);
  });

  it("revokes a grant and its refresh tokens through revoke-grant", async () => {
    const ctx = await setup();
    open = ctx.app;
    const { code, grantId } = await authorizedCode(ctx);
    const token = (await exchange(ctx.app, exchangePayload(code))).json().refreshToken as string;

    const revoke = await ctx.app.inject({
      method: "POST",
      url: "/internal/mcp-gateway/oauth/revoke-grant",
      headers: auth,
      payload: { grantId }
    });
    assert.equal(revoke.statusCode, 204);
    assert.equal((await refresh(ctx.app, token)).statusCode, 400);
  });
});

describe("MCP OAuth internal MCP handler", () => {
  async function granted(ctx: Awaited<ReturnType<typeof setup>>) {
    const { grantId } = await authorizedCode(ctx);
    return grantId;
  }

  function callMcp(ctx: Awaited<ReturnType<typeof setup>>, headers: Record<string, string>) {
    return ctx.app.inject({
      method: "POST",
      url: "/internal/mcp-gateway/mcp",
      headers,
      payload: { jsonrpc: "2.0", id: 1, method: "tools/list" }
    });
  }

  it("requires the internal secret and a valid gateway assertion", async () => {
    const ctx = await setup();
    open = ctx.app;
    const gid = await granted(ctx);
    const good = await ctx.signer.sign({ gid, scope: "contacts:read" }, { audience: mcpAssertionAudience("us") });

    assert.equal((await callMcp(ctx, { [MCP_GATEWAY_ASSERTION_HEADER]: good })).statusCode, 401);
    assert.equal((await callMcp(ctx, auth)).statusCode, 401);
    const wrongAudience = await ctx.signer.sign({ gid, scope: "contacts:read" }, { audience: mcpConsentAudience("us") });
    assert.equal((await callMcp(ctx, { ...auth, [MCP_GATEWAY_ASSERTION_HEADER]: wrongAudience })).statusCode, 401);
    const expired = await ctx.signer.sign({ gid }, { audience: mcpAssertionAudience("us"), expiresIn: "-1m" });
    assert.equal((await callMcp(ctx, { ...auth, [MCP_GATEWAY_ASSERTION_HEADER]: expired })).statusCode, 401);
    assert.equal(ctx.served.length, 0);

    assert.equal((await callMcp(ctx, { ...auth, [MCP_GATEWAY_ASSERTION_HEADER]: good })).statusCode, 200);
  });

  it("serves a delegated actor limited to the narrowest of grant, assertion and role", async () => {
    const ctx = await setup();
    open = ctx.app;
    const gid = await granted(ctx);
    const assertion = await ctx.signer.sign(
      { gid, scope: "contacts:read contacts:update campaigns:create" },
      { audience: mcpAssertionAudience("us") }
    );
    const response = await callMcp(ctx, { ...auth, [MCP_GATEWAY_ASSERTION_HEADER]: assertion });
    assert.equal(response.statusCode, 200);
    const actor = ctx.served[0]?.actor;
    assert.equal(actor?.type, "delegated");
    assert.equal(actor?.organizationId, ORG_ID);
    assert.equal(actor?.hexclaveSubject, SUBJECT);
    assert.deepEqual(actor?.scopes, ["contacts:read", "contacts:update"]);
  });

  it("rejects revoked grants, lapsed membership and inactive billing", async () => {
    const ctx = await setup();
    open = ctx.app;
    const gid = await granted(ctx);
    const assertion = await ctx.signer.sign({ gid, scope: "contacts:read" }, { audience: mcpAssertionAudience("us") });
    const headers = { ...auth, [MCP_GATEWAY_ASSERTION_HEADER]: assertion };

    ctx.store.billingStatus = "canceled";
    assert.equal((await callMcp(ctx, headers)).statusCode, 402);
    ctx.store.billingStatus = "expired";
    assert.equal((await callMcp(ctx, headers)).statusCode, 402);
    ctx.store.billingStatus = "trialing";
    assert.equal((await callMcp(ctx, headers)).statusCode, 200);

    const members = [...ctx.store.memberships];
    ctx.store.memberships.length = 0;
    assert.equal((await callMcp(ctx, headers)).statusCode, 401);
    ctx.store.memberships.push(...members);

    await ctx.store.revokeGrant(gid);
    assert.equal((await callMcp(ctx, headers)).statusCode, 401);
  });
});
