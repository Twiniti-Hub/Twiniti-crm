import { lookup as dnsLookup } from "node:dns/promises";
import { isIP } from "node:net";
import { Agent, fetch as undiciFetch } from "undici";
import { validateRedirectUris } from "./redirect-uri-policy.js";

export type CimdRegisteredClient = {
  clientId: string;
  clientName?: string;
  redirectUris: string[];
};

const FETCH_TIMEOUT_MS = 5_000;
const MAX_RESPONSE_BYTES = 64 * 1024;
const CACHE_TTL_MS = 10 * 60_000;
const CACHE_MAX_ENTRIES = 256;
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_PER_HOST = 30;
const RATE_LIMIT_MAX_HOSTS = 256;
const MAX_REDIRECT_HOPS = 0;

export type DnsLookupFn = (hostname: string) => Promise<Array<{ address: string }>>;

const defaultDnsLookup: DnsLookupFn = async (hostname) => dnsLookup(hostname, { all: true });

export function ipv4MappedIpv4Address(ip: string): string | null {
  const lower = ip.toLowerCase();
  if (!lower.startsWith("::ffff:")) return null;
  const dottedTail = lower.slice("::ffff:".length);
  if (isIP(dottedTail) === 4) return dottedTail;
  const hexMatch = /^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i.exec(dottedTail);
  if (!hexMatch) return null;
  const hi = Number.parseInt(hexMatch[1]!, 16);
  const lo = Number.parseInt(hexMatch[2]!, 16);
  return `${(hi >> 8) & 255}.${hi & 255}.${(lo >> 8) & 255}.${lo & 255}`;
}

export function normalizeIpForPolicy(ip: string): string {
  const mapped = ipv4MappedIpv4Address(ip);
  return mapped ?? ip;
}

export function isBlockedIpAddress(ip: string): boolean {
  const normalized = normalizeIpForPolicy(ip);
  if (normalized === "::" || normalized === "0.0.0.0") return true;
  if (normalized === "::1" || normalized === "127.0.0.1") return true;

  const version = isIP(normalized);
  if (version === 4) {
    const parts = normalized.split(".").map((part) => Number(part));
    if (parts[0] === 0) return true;
    if (parts[0] === 10) return true;
    if (parts[0] === 127) return true;
    if (parts[0] === 172 && parts[1]! >= 16 && parts[1]! <= 31) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 100 && parts[1]! >= 64 && parts[1]! <= 127) return true;
    if (parts[0] === 198 && parts[1]! >= 18 && parts[1]! <= 19) return true;
    return false;
  }
  if (version === 6) {
    const lower = normalized.toLowerCase();
    if (lower.startsWith("fe80:")) return true;
    if (/^f[c-d][0-9a-f]{0,2}:/i.test(lower)) return true;
    return false;
  }
  return false;
}

export function unbracketHostname(hostname: string): string {
  if (hostname.startsWith("[") && hostname.endsWith("]")) {
    return hostname.slice(1, -1);
  }
  return hostname;
}

export function hostnameLooksBlocked(hostname: string): boolean {
  const bare = unbracketHostname(hostname).toLowerCase();
  if (bare === "localhost" || bare.endsWith(".localhost")) return true;
  const asIp = isIP(bare);
  if (asIp) return isBlockedIpAddress(bare);
  return false;
}

export async function resolveHostAddresses(hostname: string, dns: DnsLookupFn = defaultDnsLookup): Promise<string[] | null> {
  const bare = unbracketHostname(hostname);
  if (hostnameLooksBlocked(hostname)) return null;
  const asIp = isIP(bare);
  if (asIp) return isBlockedIpAddress(bare) ? null : [bare];
  try {
    const records = await dns(hostname);
    if (records.length === 0) return null;
    const ips = records.map((record) => record.address);
    if (ips.some((ip) => isBlockedIpAddress(ip))) return null;
    return ips;
  } catch {
    return null;
  }
}

export async function assertFetchTargetAllowed(url: URL, dns: DnsLookupFn = defaultDnsLookup): Promise<boolean> {
  if (url.protocol !== "https:") return false;
  if (url.username || url.password) return false;
  const addresses = await resolveHostAddresses(url.hostname, dns);
  return addresses !== null;
}

const cache = new Map<string, { expiresAt: number; client: CimdRegisteredClient }>();
const rateBuckets = new Map<string, { count: number; windowStart: number }>();

export function resetCimdFetchStateForTests(): void {
  cache.clear();
  rateBuckets.clear();
}

function readCache(clientIdUrl: string, now: number): CimdRegisteredClient | undefined {
  const entry = cache.get(clientIdUrl);
  if (!entry) return undefined;
  if (entry.expiresAt <= now) {
    cache.delete(clientIdUrl);
    return undefined;
  }
  return entry.client;
}

function writeCache(clientIdUrl: string, client: CimdRegisteredClient, now: number): void {
  if (cache.has(clientIdUrl)) cache.delete(clientIdUrl);
  else if (cache.size >= CACHE_MAX_ENTRIES) {
    const oldest = cache.keys().next().value;
    if (oldest) cache.delete(oldest);
  }
  cache.set(clientIdUrl, { client, expiresAt: now + CACHE_TTL_MS });
}

function checkRateLimit(host: string, now: number): boolean {
  const existing = rateBuckets.get(host);
  if (!existing || now - existing.windowStart >= RATE_LIMIT_WINDOW_MS) {
    if (!rateBuckets.has(host) && rateBuckets.size >= RATE_LIMIT_MAX_HOSTS) {
      const oldest = rateBuckets.keys().next().value;
      if (oldest) rateBuckets.delete(oldest);
    }
    rateBuckets.set(host, { count: 1, windowStart: now });
    return true;
  }
  if (existing.count >= RATE_LIMIT_MAX_PER_HOST) return false;
  existing.count += 1;
  return true;
}

async function readJsonBodyLimitedStream(response: Response): Promise<unknown | null> {
  if (!response.body) return null;
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_RESPONSE_BYTES) {
        await reader.cancel("cimd_response_too_large");
        return null;
      }
      chunks.push(value);
    }
  } catch {
    return null;
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  try {
    return JSON.parse(new TextDecoder().decode(merged));
  } catch {
    return null;
  }
}

function pinnedHttpsFetch(url: URL, pinnedAddress: string, signal: AbortSignal): Promise<Response> {
  const family = isIP(pinnedAddress) === 6 ? 6 : 4;
  const dispatcher = new Agent({
    connect: {
      lookup(_hostname, _options, callback) {
        callback(null, [{ address: pinnedAddress, family }]);
      }
    }
  });
  return undiciFetch(url.toString(), {
    dispatcher,
    signal,
    redirect: "manual",
    headers: { host: url.host }
  }) as Promise<Response>;
}

export type FetchCimdOptions = {
  dnsLookup?: DnsLookupFn;
  now?: number;
  httpsFetch?: (url: URL, pinnedAddress: string, signal: AbortSignal) => Promise<Response>;
};

export async function fetchCimdClientDocument(
  clientIdUrl: string,
  options: FetchCimdOptions = {}
): Promise<CimdRegisteredClient | null> {
  const dns = options.dnsLookup ?? defaultDnsLookup;
  const httpsFetch = options.httpsFetch ?? pinnedHttpsFetch;
  const now = options.now ?? Date.now();

  const cached = readCache(clientIdUrl, now);
  if (cached) return cached;

  let url: URL;
  try {
    url = new URL(clientIdUrl);
  } catch {
    return null;
  }
  if (url.protocol !== "https:") return null;
  if (url.username || url.password) return null;
  const addresses = await resolveHostAddresses(url.hostname, dns);
  if (!addresses || addresses.length === 0) return null;
  if (!checkRateLimit(url.hostname, now)) return null;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    for (let hop = 0; hop <= MAX_REDIRECT_HOPS; hop += 1) {
      const pinnedAddress = addresses[0]!;
      const response = await httpsFetch(url, pinnedAddress, controller.signal);
      if (response.status >= 300 && response.status < 400) return null;
      if (!response.ok) return null;

      const doc = (await readJsonBodyLimitedStream(response)) as {
        client_id?: string;
        redirect_uris?: string[];
        client_name?: string;
      } | null;
      if (!doc) return null;
      if (doc.client_id !== clientIdUrl) return null;
      const redirectUris = Array.isArray(doc.redirect_uris) ? doc.redirect_uris : [];
      if (validateRedirectUris(redirectUris)) return null;
      const client = { clientId: clientIdUrl, clientName: doc.client_name, redirectUris };
      writeCache(clientIdUrl, client, now);
      return client;
    }
    return null;
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}