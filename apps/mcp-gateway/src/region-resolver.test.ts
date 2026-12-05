import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { hashAgentCredential } from "./agent-credential-hash.js";
import { clearRegionLookupCache, resolveRegionFromLoopAgentToken } from "./region-resolver.js";
import type { GatewayEnv } from "./env.js";

const internalSecret = "test-internal-secret-16";
const agentToken = "twiniti_agent_aaaaaaaaaaaaaaaaaaaaaaaa";
const credentialHash = hashAgentCredential(agentToken);

function baseEnv(loopUrls: Record<"us" | "eu" | "uk", string>): GatewayEnv {
  return {
    PORT: 0,
    DEPLOYMENT_ENV: "development",
    MCP_GATEWAY_BEARER_TOKEN: "gateway-test-token-16chars",
    MCP_GATEWAY_INTERNAL_SECRET: internalSecret,
    REGION_LOOKUP_CACHE_TTL_MS: 60_000,
    ENABLED_BACKENDS: "loop",
    LOOP_MCP_URL_US: loopUrls.us,
    LOOP_MCP_URL_EU: loopUrls.eu,
    LOOP_MCP_URL_UK: loopUrls.uk,
    MCP_BACKEND_TIMEOUT_MS: 5_000,
    enabledBackends: ["loop"],
    loopUrls
  };
}

function lookupHandler(owner: Partial<Record<"us" | "eu" | "uk", boolean>>) {
  return async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input.toString();
    const region = (["us", "eu", "uk"] as const).find((code) => url.includes(`loop-${code}.test`));
    if (!region) return new Response("not found", { status: 404 });
  const auth = init?.headers && "authorization" in init.headers
      ? String((init.headers as Record<string, string>).authorization)
      : "";
    if (auth !== `Bearer ${internalSecret}`) return new Response("unauthorized", { status: 401 });
    const body = JSON.parse(String(init?.body)) as { credentialHash: string };
    if (body.credentialHash !== credentialHash) return new Response("missing", { status: 404 });
    return new Response(null, { status: owner[region] ? 204 : 404 });
  };
}

afterEach(() => {
  clearRegionLookupCache();
});

describe("resolveRegionFromLoopAgentToken", () => {
  it("routes to the sole matching region", async () => {
    const loopUrls = {
      us: "http://loop-us.test/mcp",
      eu: "http://loop-eu.test/mcp",
      uk: "http://loop-uk.test/mcp"
    };
    const env = baseEnv(loopUrls);
    const resolution = await resolveRegionFromLoopAgentToken(env, agentToken, {
      lookupFetch: lookupHandler({ eu: true })
    });
    assert.deepEqual(resolution, { ok: true, region: "eu" });
  });

  it("returns unknown when no region matches", async () => {
    const loopUrls = {
      us: "http://loop-us.test/mcp",
      eu: "http://loop-eu.test/mcp",
      uk: "http://loop-uk.test/mcp"
    };
    const resolution = await resolveRegionFromLoopAgentToken(baseEnv(loopUrls), agentToken, {
      lookupFetch: lookupHandler({})
    });
    assert.deepEqual(resolution, { ok: false, reason: "unknown" });
  });

  it("returns ambiguous when multiple regions match", async () => {
    const loopUrls = {
      us: "http://loop-us.test/mcp",
      eu: "http://loop-eu.test/mcp",
      uk: "http://loop-uk.test/mcp"
    };
    const resolution = await resolveRegionFromLoopAgentToken(baseEnv(loopUrls), agentToken, {
      lookupFetch: lookupHandler({ us: true, uk: true })
    });
    assert.deepEqual(resolution, { ok: false, reason: "ambiguous" });
  });

  it("caches positive hits until TTL then re-queries", async () => {
    const loopUrls = {
      us: "http://loop-us.test/mcp",
      eu: "http://loop-eu.test/mcp",
      uk: "http://loop-uk.test/mcp"
    };
    const env = baseEnv(loopUrls);
    env.REGION_LOOKUP_CACHE_TTL_MS = 1_000;
    let owned = true;
    const fetchMock = lookupHandler({ us: true });
    const instrumented: typeof fetch = async (input, init) => {
      if (!owned) return new Response(null, { status: 404 });
      return fetchMock(input, init);
    };

    const first = await resolveRegionFromLoopAgentToken(env, agentToken, {
      lookupFetch: instrumented,
      now: 1_000
    });
    assert.deepEqual(first, { ok: true, region: "us" });

    owned = false;
    const cached = await resolveRegionFromLoopAgentToken(env, agentToken, {
      lookupFetch: instrumented,
      now: 1_500
    });
    assert.deepEqual(cached, { ok: true, region: "us" });

    const afterTtl = await resolveRegionFromLoopAgentToken(env, agentToken, {
      lookupFetch: instrumented,
      now: 2_100
    });
    assert.deepEqual(afterTtl, { ok: false, reason: "unknown" });
  });
});