import { createHash } from "node:crypto";
import { createLocalJWKSet, jwtVerify, SignJWT } from "jose";
import type { GatewayEnv } from "../env.js";
import { loadGatewaySigningKey } from "./keys.js";

const DCR_REDIRECT_HOST_ALLOWLIST = new Set([
  "chatgpt.com",
  "www.chatgpt.com",
  "www.cursor.com",
  "cursor.com",
  "localhost",
  "127.0.0.1"
]);

export type RegisteredClient = {
  clientId: string;
  clientName?: string;
  redirectUris: string[];
};

function redirectHostAllowed(uri: string): boolean {
  try {
    const parsed = new URL(uri);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return false;
    if (parsed.protocol === "http:" && parsed.hostname !== "localhost" && parsed.hostname !== "127.0.0.1") {
      return false;
    }
    return DCR_REDIRECT_HOST_ALLOWLIST.has(parsed.hostname);
  } catch {
    return false;
  }
}

export function validateRedirectUris(redirectUris: string[]): string | null {
  if (redirectUris.length === 0) return "redirect_uris required";
  for (const uri of redirectUris) {
    if (!redirectHostAllowed(uri)) return `redirect_uri not allowed: ${uri}`;
  }
  return null;
}

export async function registerDynamicClient(env: GatewayEnv, input: { redirect_uris: string[]; client_name?: string }) {
  const validation = validateRedirectUris(input.redirect_uris);
  if (validation) throw new Error(validation);
  const key = await loadGatewaySigningKey(env);
  const clientId = await new SignJWT({
    redirect_uris: input.redirect_uris,
    client_name: input.client_name ?? "MCP client"
  })
    .setProtectedHeader({ alg: "ES256", kid: key.kid })
    .setIssuer(env.MCP_OAUTH_ISSUER)
    .setIssuedAt()
    .sign(key.privateKey);

  return {
    client_id: clientId,
    client_id_issued_at: Math.floor(Date.now() / 1000),
    client_name: input.client_name,
    redirect_uris: input.redirect_uris,
    grant_types: ["authorization_code", "refresh_token"],
    response_types: ["code"],
    token_endpoint_auth_method: "none"
  };
}

async function verifyDcrClientId(env: GatewayEnv, clientId: string): Promise<RegisteredClient | null> {
  try {
    const key = await loadGatewaySigningKey(env);
    const { payload } = await jwtVerify(clientId, createLocalJWKSet({ keys: [key.publicJwk] }), {
      issuer: env.MCP_OAUTH_ISSUER,
      algorithms: ["ES256"]
    });
    const redirectUris = Array.isArray(payload.redirect_uris)
      ? payload.redirect_uris.filter((uri): uri is string => typeof uri === "string")
      : [];
    if (redirectUris.length === 0) return null;
    return {
      clientId,
      clientName: typeof payload.client_name === "string" ? payload.client_name : undefined,
      redirectUris
    };
  } catch {
    return null;
  }
}

function isPrivateIp(hostname: string): boolean {
  if (hostname === "localhost" || hostname.endsWith(".localhost")) return true;
  if (/^127\./.test(hostname) || hostname === "0.0.0.0") return true;
  if (/^10\./.test(hostname) || /^192\.168\./.test(hostname)) return true;
  if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(hostname)) return true;
  if (hostname === "::1" || hostname.startsWith("fc") || hostname.startsWith("fd")) return true;
  return false;
}

export async function fetchCimdClient(clientIdUrl: string): Promise<RegisteredClient | null> {
  let url: URL;
  try {
    url = new URL(clientIdUrl);
  } catch {
    return null;
  }
  if (url.protocol !== "https:") return null;
  if (isPrivateIp(url.hostname)) return null;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5_000);
  try {
    const response = await fetch(clientIdUrl, { signal: controller.signal, redirect: "manual" });
    if (response.status >= 300 && response.status < 400) return null;
    if (!response.ok) return null;
    const doc = (await response.json()) as { client_id?: string; redirect_uris?: string[]; client_name?: string };
    if (doc.client_id !== clientIdUrl) return null;
    const redirectUris = Array.isArray(doc.redirect_uris) ? doc.redirect_uris : [];
    if (validateRedirectUris(redirectUris)) return null;
    return { clientId: clientIdUrl, clientName: doc.client_name, redirectUris };
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

const cimdCache = new Map<string, { expiresAt: number; client: RegisteredClient }>();

export async function resolveOAuthClient(env: GatewayEnv, clientId: string): Promise<RegisteredClient | null> {
  if (clientId.startsWith("https://")) {
    const cached = cimdCache.get(clientId);
    if (cached && cached.expiresAt > Date.now()) return cached.client;
    const client = await fetchCimdClient(clientId);
    if (client) cimdCache.set(clientId, { client, expiresAt: Date.now() + 10 * 60_000 });
    return client;
  }
  return verifyDcrClientId(env, clientId);
}

export function sha256Base64Url(value: string): string {
  return createHash("sha256").update(value).digest("base64url");
}