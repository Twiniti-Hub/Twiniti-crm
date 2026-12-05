import { hashAgentCredential } from "./agent-credential-hash.js";
import { loopAgentCredentialLookupUrl } from "./loop-internal-url.js";
import type { GatewayEnv } from "./env.js";
import { REGION_CODES, type RegionCode } from "./types.js";

export const REGION_LOOKUP_CACHE_TTL_MS = 60_000;
const POSITIVE_CACHE_MAX_ENTRIES = 10_000;

type LookupFetch = typeof fetch;

export type RegionLookupDiagnostic = {
  region: RegionCode;
  status: number;
  kind: "config_or_auth";
};

type CacheEntry = {
  region: RegionCode;
  expiresAt: number;
};

const positiveCache = new Map<string, CacheEntry>();

export function clearRegionLookupCache(): void {
  positiveCache.clear();
}

function readCache(credentialHash: string, now: number): RegionCode | undefined {
  const entry = positiveCache.get(credentialHash);
  if (!entry) return undefined;
  if (entry.expiresAt <= now) {
    positiveCache.delete(credentialHash);
    return undefined;
  }
  return entry.region;
}

function writeCache(credentialHash: string, region: RegionCode, now: number, ttlMs: number): void {
  if (positiveCache.has(credentialHash)) {
    positiveCache.delete(credentialHash);
  } else if (positiveCache.size >= POSITIVE_CACHE_MAX_ENTRIES) {
    const oldest = positiveCache.keys().next().value;
    if (oldest) positiveCache.delete(oldest);
  }
  positiveCache.set(credentialHash, { region, expiresAt: now + ttlMs });
}

type LookupOutcome = "match" | "no_match" | "unavailable";

async function lookupCredentialInRegion(
  env: GatewayEnv,
  region: RegionCode,
  credentialHash: string,
  lookupFetch: LookupFetch,
  onDiagnostic?: (event: RegionLookupDiagnostic) => void
): Promise<LookupOutcome> {
  const lookupUrl = loopAgentCredentialLookupUrl(env.loopUrls[region]);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), env.REGION_LOOKUP_TIMEOUT_MS);
  try {
    const response = await lookupFetch(lookupUrl, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${env.MCP_GATEWAY_INTERNAL_SECRET}`
      },
      body: JSON.stringify({ credentialHash }),
      signal: controller.signal
    });
    if (response.status === 204) return "match";
    if (response.status === 404) return "no_match";
    if (response.status === 401 || response.status === 403 || response.status === 429) {
      onDiagnostic?.({ region, status: response.status, kind: "config_or_auth" });
      return "unavailable";
    }
    if (response.status >= 500) return "unavailable";
    return "no_match";
  } catch {
    return "unavailable";
  } finally {
    clearTimeout(timeout);
  }
}

export type RegionResolution =
  | { ok: true; region: RegionCode }
  | { ok: false; reason: "unknown" | "ambiguous" | "unavailable" };

export async function resolveRegionFromLoopAgentToken(
  env: GatewayEnv,
  agentToken: string,
  options: { lookupFetch?: LookupFetch; now?: number; onDiagnostic?: (event: RegionLookupDiagnostic) => void } = {}
): Promise<RegionResolution> {
  const lookupFetch = options.lookupFetch ?? fetch;
  const now = options.now ?? Date.now();
  const credentialHash = hashAgentCredential(agentToken);
  const cached = readCache(credentialHash, now);
  if (cached) return { ok: true, region: cached };

  if (!env.MCP_GATEWAY_INTERNAL_SECRET) {
    return { ok: false, reason: "unknown" };
  }

  return new Promise((resolve) => {
    let hits: RegionCode[] = [];
    let unavailableCount = 0;
    let pending: number = REGION_CODES.length;
    let settled = false;

    const finish = (result: RegionResolution) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };

    const considerSuccess = () => {
      if (settled) return;
      if (hits.length >= 2) {
        finish({ ok: false, reason: "ambiguous" });
        return;
      }
      if (hits.length === 1) {
        writeCache(credentialHash, hits[0]!, now, env.REGION_LOOKUP_CACHE_TTL_MS);
        finish({ ok: true, region: hits[0]! });
      }
    };

    const considerFailure = () => {
      if (settled || pending !== 0 || hits.length > 0) return;
      if (unavailableCount > 0) {
        finish({ ok: false, reason: "unavailable" });
        return;
      }
      finish({ ok: false, reason: "unknown" });
    };

    for (const region of REGION_CODES) {
      void lookupCredentialInRegion(env, region, credentialHash, lookupFetch, options.onDiagnostic).then((outcome) => {
        if (settled) return;
        pending -= 1;
        if (outcome === "match") {
          hits.push(region);
          queueMicrotask(considerSuccess);
          return;
        }
        if (outcome === "unavailable") {
          unavailableCount += 1;
        }
        considerFailure();
      });
    }
  });
}