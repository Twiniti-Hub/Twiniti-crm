import assert from "node:assert/strict";
import Fastify from "fastify";
import { describe, it } from "node:test";
import type { AppEnv } from "@twiniti/config";
import { hashCredential } from "@twiniti/db";
import {
  internalSecretMatches,
  registerMcpGatewayInternalRoutes
} from "../routes/mcp-gateway-internal.js";

const internalSecret = "test-internal-secret-16";

async function postLookup(
  env: AppEnv,
  deps: Parameters<typeof registerMcpGatewayInternalRoutes>[3],
  payload: Record<string, unknown>,
  authorization?: string
) {
  const app = Fastify();
  registerMcpGatewayInternalRoutes(app, {} as never, env, deps);
  await app.ready();
  const response = await app.inject({
    method: "POST",
    url: "/internal/mcp-gateway/agent-credential-lookup",
    headers: authorization ? { authorization } : {},
    payload
  });
  await app.close();
  return response;
}

describe("MCP gateway internal agent credential lookup", () => {
  it("returns 404 when internal secret is not configured", async () => {
    const response = await postLookup(
      { MCP_GATEWAY_INTERNAL_SECRET: "" } as AppEnv,
      {},
      { credentialHash: hashCredential("twiniti_agent_x") },
      `Bearer ${internalSecret}`
    );
    assert.equal(response.statusCode, 404);
  });

  it("compares internal secrets via SHA-256 digests", () => {
    assert.equal(internalSecretMatches(`Bearer ${internalSecret}`, internalSecret), true);
    assert.equal(internalSecretMatches("Bearer shorter", internalSecret), false);
    assert.equal(internalSecretMatches(`Bearer ${internalSecret}xtra`, internalSecret), false);
  });

  it("returns 401 without service auth and 400 for invalid hash bodies", async () => {
    const env = { MCP_GATEWAY_INTERNAL_SECRET: internalSecret } as AppEnv;

    const unauthorized = await postLookup(env, {}, { credentialHash: hashCredential("twiniti_agent_active") });
    assert.equal(unauthorized.statusCode, 401);

    const invalid = await postLookup(
      env,
      {},
      { credentialHash: "not-a-sha256" },
      `Bearer ${internalSecret}`
    );
    assert.equal(invalid.statusCode, 400);
  });

  it("returns 204 for an active credential hash and 404 for revoked or expired", async () => {
    const env = { MCP_GATEWAY_INTERNAL_SECRET: internalSecret } as AppEnv;
    const activeHash = hashCredential("twiniti_agent_active_row");
    const revokedHash = hashCredential("twiniti_agent_revoked_row");
    const expiredHash = hashCredential("twiniti_agent_expired_row");

    const lookupActive = async (credentialHash: string) => credentialHash === activeHash.toLowerCase();

    const active = await postLookup(
      env,
      { lookupActive },
      { credentialHash: activeHash },
      `Bearer ${internalSecret}`
    );
    assert.equal(active.statusCode, 204);

    const revoked = await postLookup(
      env,
      { lookupActive },
      { credentialHash: revokedHash },
      `Bearer ${internalSecret}`
    );
    assert.equal(revoked.statusCode, 404);

    const expired = await postLookup(
      env,
      { lookupActive: async () => false },
      { credentialHash: expiredHash },
      `Bearer ${internalSecret}`
    );
    assert.equal(expired.statusCode, 404);
  });
});