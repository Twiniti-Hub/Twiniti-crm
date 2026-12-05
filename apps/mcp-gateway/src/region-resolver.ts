import { hashAgentCredential } from "./agent-credential-hash.js";
import { loopAgentCredentialLookupUrl } from "./loop-internal-url.js";
import type { GatewayEnv } from "./env.js";
import { REGION_CODES, type RegionCode } from "./types.js";

export const REGION_LOOKUP_CACHE_TTL_MS = 60_000;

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
  const timeout = setTimeout(() => controller.abort(), env.MCP_BACKEND_TIMEOUT_MS);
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

  const matches: RegionCode[] = [];
  await Promise.all(
    REGION_CODES.map(async (region) => {
      if (await regionOwnsCredentialHash(env, region, credentialHash, lookupFetch)) {
        matches.push(region);
      }
    })
  );

  if (matches.length === 1) {
    writeCache(credentialHash, matches[0]!, now, env.REGION_LOOKUP_CACHE_TTL_MS);
    return { ok: true, region: matches[0]! };
  }
  return { ok: false, reason: matches.length === 0 ? "unknown" : "ambiguous" };
}