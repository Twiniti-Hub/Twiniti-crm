import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { hashAgentCredential } from "./agent-credential-hash.js";
import { clearRegionLookupCache, resolveRegionFromLoopAgentToken } from "./region-resolver.js";
import { loadGatewayEnv, type GatewayEnv } from "./env.js";

const internalSecret = "test-internal-secret-16";
const agentToken = "twiniti_agent_aaaaaaaaaaaaaaaaaaaaaaaa";
const credentialHash = hashAgentCredential(agentToken);

function baseEnv(loopUrls: Record<"us" | "eu" | "uk", string>): GatewayEnv {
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

  it("returns unavailable when owning region times out and peers miss", async () => {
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
    assert.deepEqual(resolution, { ok: false, reason: "unavailable" });
    assert.ok(elapsed >= 180 && elapsed < 600, `expected lookup timeout near 200ms, took ${elapsed}ms`);
  });

  it("returns unavailable when any region responds 401, 403 or 429", async () => {
    for (const status of [401, 403, 429] as const) {
      const diagnostics: Array<{ status: number }> = [];
      const lookupFetch: typeof fetch = async (input) => {
        const url = input.toString();
        if (url.includes("loop-eu.test")) return new Response(null, { status });
        return new Response(null, { status: 404 });
      };
      const resolution = await resolveRegionFromLoopAgentToken(baseEnv(loopUrls), agentToken, {
        lookupFetch,
        onDiagnostic: (event) => diagnostics.push(event)
      });
      assert.deepEqual(resolution, { ok: false, reason: "unavailable" }, `status ${status}`);
      assert.equal(diagnostics.length, 1);
      assert.equal(diagnostics[0]?.status, status);
    }
  });

  it("returns unavailable for no-match, 503, and timeout across regions", async () => {
    const env = baseEnv(loopUrls);
    const lookupFetch: typeof fetch = async (input, init) => {
      const url = input.toString();
      if (url.includes("loop-us.test")) return new Response(null, { status: 404 });
      if (url.includes("loop-eu.test")) return new Response(null, { status: 503 });
      if (url.includes("loop-uk.test")) {
        await new Promise((_, reject) => {
          init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
        });
      }
      return new Response(null, { status: 404 });
    };
    const resolution = await resolveRegionFromLoopAgentToken(env, agentToken, { lookupFetch });
    assert.deepEqual(resolution, { ok: false, reason: "unavailable" });
  });

  it("resolves to matching region while another returns 503", async () => {
    const lookupFetch: typeof fetch = async (input, init) => {
      const url = input.toString();
      if (url.includes("loop-eu.test")) return new Response(null, { status: 503 });
      return lookupHandler({ us: true })(input, init);
    };
    const resolution = await resolveRegionFromLoopAgentToken(baseEnv(loopUrls), agentToken, { lookupFetch });
    assert.deepEqual(resolution, { ok: true, region: "us" });
  });

  it("does not cache unavailable lookups", async () => {
    const env = baseEnv(loopUrls);
    let warmed = false;
    const lookupFetch: typeof fetch = async (input, init) => {
      if (!warmed) {
        const url = input.toString();
        if (url.includes("loop-eu.test")) return new Response(null, { status: 503 });
        return new Response(null, { status: 404 });
      }
      return lookupHandler({ us: true })(input, init);
    };
    const first = await resolveRegionFromLoopAgentToken(env, agentToken, { lookupFetch });
    assert.deepEqual(first, { ok: false, reason: "unavailable" });
    warmed = true;
    const second = await resolveRegionFromLoopAgentToken(env, agentToken, { lookupFetch });
    assert.deepEqual(second, { ok: true, region: "us" });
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