import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { FastifyRequest } from "fastify";
import { hashAgentCredential } from "./agent-credential-hash.js";
import { buildRequestContext } from "./request-context.js";
import { loadGatewayEnv } from "./env.js";

const internalSecret = "test-internal-secret-16";
const agentToken = "twiniti_agent_cccccccccccccccccccccc";
const credentialHash = hashAgentCredential(agentToken);

const loopUrls = {
  us: "http://loop-us.test/mcp",
  eu: "http://loop-eu.test/mcp",
  uk: "http://loop-uk.test/mcp"
};

function baseEnv() {
  return loadGatewayEnv({
    MCP_GATEWAY_BEARER_TOKEN: "gateway-test-token-16chars",
    MCP_GATEWAY_INTERNAL_SECRET: internalSecret,
    REGION_LOOKUP_TIMEOUT_MS: "200",
    LOOP_MCP_URL_US: loopUrls.us,
    LOOP_MCP_URL_EU: loopUrls.eu,
    LOOP_MCP_URL_UK: loopUrls.uk,
    MCP_OAUTH_ISSUER: "https://loop-mcp.test",
    MCP_OAUTH_RESOURCE: "https://loop-mcp.test"
  });
}

describe("buildRequestContext resolver diagnostics", () => {
  it("logs config/auth lookup failures without secrets", async () => {
    const logs: Array<{ msg?: string; region?: string; httpStatus?: number }> = [];
    const request = {
      headers: { "x-twiniti-backend-loop": `Bearer ${agentToken}` },
      log: {
        warn(payload: { region?: string; httpStatus?: number }, message: string) {
          logs.push({ ...payload, msg: message });
        }
      }
    } as unknown as FastifyRequest;
    const env = baseEnv();
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async (input) => {
      const url = input.toString();
      if (url.includes("loop-eu.test")) return new Response(null, { status: 401 });
      return new Response(null, { status: 404 });
    };
    try {
      const result = await buildRequestContext(request, env);
      assert.deepEqual(result, { error: "unavailable" });
      assert.equal(logs.length, 1);
      assert.equal(logs[0]?.msg, "mcp_gateway_agent_credential_lookup_config_or_auth");
      assert.equal(logs[0]?.region, "eu");
      assert.equal(logs[0]?.httpStatus, 401);
      void credentialHash;
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});