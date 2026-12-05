import { hashAgentCredential } from "./agent-credential-hash.js";
import { loopAgentCredentialLookupUrl } from "./loop-internal-url.js";
import type { GatewayEnv } from "./env.js";
import { REGION_CODES, type RegionCode } from "./types.js";

export const REGION_LOOKUP_CACHE_TTL_MS = 60_000;
const POSITIVE_CACHE_MAX_ENTRIES = 10_000;

type LookupFetch = typeof fetch;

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

async function regionOwnsCredentialHash(
  env: GatewayEnv,
  region: RegionCode,
  credentialHash: string,
  lookupFetch: LookupFetch
): Promise<boolean> {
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
    return response.status === 204;
  } catch {
    return false;
  } finally {
    clearTimeout(timeout);
  }
}

export type RegionResolution =
  | { ok: true; region: RegionCode }
  | { ok: false; reason: "unknown" | "ambiguous" };

export async function resolveRegionFromLoopAgentToken(
  env: GatewayEnv,
  agentToken: string,
  options: { lookupFetch?: LookupFetch; now?: number } = {}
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
    let pending = REGION_CODES.length;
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

    for (const region of REGION_CODES) {
      void regionOwnsCredentialHash(env, region, credentialHash, lookupFetch).then((owns) => {
        if (settled) return;
        pending -= 1;
        if (owns) {
          hits.push(region);
          queueMicrotask(considerSuccess);
          return;
        }
        if (pending === 0 && hits.length === 0) {
          finish({ ok: false, reason: "unknown" });
        }
      });
    }
  });
}