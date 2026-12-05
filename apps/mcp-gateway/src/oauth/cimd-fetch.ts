import { lookup as dnsLookup } from "node:dns/promises";
import { isIP } from "node:net";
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
const MAX_REDIRECT_HOPS = 0;

type FetchFn = typeof fetch;
export type DnsLookupFn = (hostname: string) => Promise<Array<{ address: string }>>;

const defaultDnsLookup: DnsLookupFn = async (hostname) => dnsLookup(hostname, { all: true });

export function isBlockedIpAddress(ip: string): boolean {
  if (ip === "::" || ip === "0.0.0.0") return true;
  if (ip === "::1" || ip === "127.0.0.1") return true;

  const version = isIP(ip);
  if (version === 4) {
    const parts = ip.split(".").map((part) => Number(part));
    if (parts[0] === 10) return true;
    if (parts[0] === 172 && parts[1]! >= 16 && parts[1]! <= 31) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    return false;
  }
  if (version === 6) {
    const lower = ip.toLowerCase();
    if (lower.startsWith("fe80:")) return true;
    if (/^f[c-d][0-9a-f]{0,2}:/i.test(lower)) return true;
    return false;
  }
  return false;
}

export function hostnameLooksBlocked(hostname: string): boolean {
  const normalized = hostname.toLowerCase();
  if (normalized === "localhost" || normalized.endsWith(".localhost")) return true;
  const asIp = isIP(normalized);
  if (asIp) return isBlockedIpAddress(normalized);
  return false;
}

export async function resolveHostAddresses(hostname: string, dns: DnsLookupFn = defaultDnsLookup): Promise<string[] | null> {
  if (hostnameLooksBlocked(hostname)) return null;
  const asIp = isIP(hostname);
  if (asIp) return isBlockedIpAddress(hostname) ? null : [hostname];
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
  const bucket = rateBuckets.get(host);
  if (!bucket || now - bucket.windowStart >= RATE_LIMIT_WINDOW_MS) {
    rateBuckets.set(host, { count: 1, windowStart: now });
    return true;
  }
  if (bucket.count >= RATE_LIMIT_MAX_PER_HOST) return false;
  bucket.count += 1;
  return true;
}

async function readJsonBodyLimited(response: Response): Promise<unknown | null> {
  const lengthHeader = response.headers.get("content-length");
  if (lengthHeader) {
    const length = Number(lengthHeader);
    if (Number.isFinite(length) && length > MAX_RESPONSE_BYTES) return null;
  }
  const buffer = await response.arrayBuffer();
  if (buffer.byteLength > MAX_RESPONSE_BYTES) return null;
  try {
    return JSON.parse(new TextDecoder().decode(buffer));
  } catch {
    return null;
  }
}

export type FetchCimdOptions = {
  fetchImpl?: FetchFn;
  dnsLookup?: DnsLookupFn;
  now?: number;
};

export async function fetchCimdClientDocument(
  clientIdUrl: string,
  options: FetchCimdOptions = {}
): Promise<CimdRegisteredClient | null> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const dns = options.dnsLookup ?? defaultDnsLookup;
  const now = options.now ?? Date.now();

  const cached = readCache(clientIdUrl, now);
  if (cached) return cached;

  let url: URL;
  try {
    url = new URL(clientIdUrl);
  } catch {
    return null;
  }
  if (!(await assertFetchTargetAllowed(url, dns))) return null;
  if (!checkRateLimit(url.hostname, now)) return null;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    let currentUrl = url;
    for (let hop = 0; hop <= MAX_REDIRECT_HOPS; hop += 1) {
      const response = await fetchImpl(currentUrl.toString(), { signal: controller.signal, redirect: "manual" });
      if (response.status >= 300 && response.status < 400) return null;
      if (!response.ok) return null;

      const doc = (await readJsonBodyLimited(response)) as {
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