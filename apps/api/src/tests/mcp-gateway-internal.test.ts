import assert from "node:assert/strict";
import Fastify from "fastify";
import { describe, it } from "node:test";
import type { AppEnv } from "@twiniti/config";
import { hashCredential } from "@twiniti/db";
import { registerMcpGatewayInternalRoutes } from "../routes/mcp-gateway-internal.js";

const internalSecret = "test-internal-secret-16";

describe("MCP gateway internal agent credential lookup", () => {
  it("returns 404 when internal secret is not configured", async () => {
    const app = Fastify();
    registerMcpGatewayInternalRoutes(app, {} as never, { MCP_GATEWAY_INTERNAL_SECRET: "" } as AppEnv);
    await app.ready();
    const response = await app.inject({
      method: "POST",
      url: "/internal/mcp-gateway/agent-credential-lookup",
      headers: { authorization: `Bearer ${internalSecret}` },
      payload: { credentialHash: hashCredential("twiniti_agent_x") }
    });
    await app.close();
    assert.equal(response.statusCode, 404);
  });

  it("returns 401 without service auth and 400 for invalid hash bodies", async () => {
    const app = Fastify();
    registerMcpGatewayInternalRoutes(app, {} as never, { MCP_GATEWAY_INTERNAL_SECRET: internalSecret } as AppEnv);
    await app.ready();

    const unauthorized = await app.inject({
      method: "POST",
      url: "/internal/mcp-gateway/agent-credential-lookup",
      payload: { credentialHash: hashCredential("twiniti_agent_active") }
    });
    assert.equal(unauthorized.statusCode, 401);

    const invalid = await app.inject({
      method: "POST",
      url: "/internal/mcp-gateway/agent-credential-lookup",
      headers: { authorization: `Bearer ${internalSecret}` },
      payload: { credentialHash: "not-a-sha256" }
    });
    await app.close();
    assert.equal(invalid.statusCode, 400);
  });
});