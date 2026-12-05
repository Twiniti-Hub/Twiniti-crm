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
    REGION_LOOKUP_TIMEOUT_MS: 200,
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
  const loopUrls = {
    us: "http://loop-us.test/mcp",
    eu: "http://loop-eu.test/mcp",
    uk: "http://loop-uk.test/mcp"
  };

  it("routes to the sole matching region", async () => {
    const resolution = await resolveRegionFromLoopAgentToken(baseEnv(loopUrls), agentToken, {
      lookupFetch: lookupHandler({ eu: true })
    });
    assert.deepEqual(resolution, { ok: true, region: "eu" });
  });

  it("returns unknown when no region matches", async () => {
    const resolution = await resolveRegionFromLoopAgentToken(baseEnv(loopUrls), agentToken, {
      lookupFetch: lookupHandler({})
    });
    assert.deepEqual(resolution, { ok: false, reason: "unknown" });
  });

  it("returns unknown when internal secret is unset on the gateway", async () => {
    const env = baseEnv(loopUrls);
    env.MCP_GATEWAY_INTERNAL_SECRET = undefined;
    const resolution = await resolveRegionFromLoopAgentToken(env, agentToken, {
      lookupFetch: lookupHandler({ us: true })
    });
    assert.deepEqual(resolution, { ok: false, reason: "unknown" });
  });

  it("returns ambiguous when multiple regions match", async () => {
    const resolution = await resolveRegionFromLoopAgentToken(baseEnv(loopUrls), agentToken, {
      lookupFetch: lookupHandler({ us: true, uk: true })
    });
    assert.deepEqual(resolution, { ok: false, reason: "ambiguous" });
  });

  it("resolves quickly when another region is hanging but a peer returns 204", async () => {
    const env = baseEnv(loopUrls);
    const lookupFetch: typeof fetch = async (input, init) => {
      const url = input.toString();
      if (url.includes("loop-us.test")) {
        await new Promise((_, reject) => {
          init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
        });
      }
      return lookupHandler({ eu: true })(input, init);
    };
    const started = performance.now();
    const resolution = await resolveRegionFromLoopAgentToken(env, agentToken, { lookupFetch });
    const elapsed = performance.now() - started;
    assert.deepEqual(resolution, { ok: true, region: "eu" });
    assert.ok(elapsed < 150, `expected fast resolve, took ${elapsed}ms`);
  });

  it("returns unknown after lookup timeout when the only owning region hangs", async () => {
    const env = baseEnv(loopUrls);
    const lookupFetch: typeof fetch = async (input, init) => {
      const url = input.toString();
      if (url.includes("loop-us.test")) {
        await new Promise((_, reject) => {
          init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
        });
      }
      return lookupHandler({ us: true })(input, init);
    };
    const started = performance.now();
    const resolution = await resolveRegionFromLoopAgentToken(env, agentToken, { lookupFetch });
    const elapsed = performance.now() - started;
    assert.deepEqual(resolution, { ok: false, reason: "unknown" });
    assert.ok(elapsed >= 180 && elapsed < 600, `expected lookup timeout near 200ms, took ${elapsed}ms`);
  });

  it("caches positive hits until TTL then re-queries", async () => {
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