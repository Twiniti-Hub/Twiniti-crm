import type { GatewayEnv } from "./env.js";

let sunsetInstantMs: number | null = null;

export function resetLegacyAuthSunsetForTests(): void {
  sunsetInstantMs = null;
}

export function initLegacyAuthSunset(env: GatewayEnv, warn: (message: string) => void): void {
  sunsetInstantMs = null;
  const raw = env.MCP_LEGACY_AUTH_SUNSET?.trim();
  if (!raw) return;

  const parsedMs = Date.parse(raw);
  if (Number.isNaN(parsedMs)) {
    warn("MCP_LEGACY_AUTH_SUNSET is set but is not a valid ISO 8601 date; Sunset header will not be sent");
    return;
  }
  if (parsedMs <= Date.now()) {
    warn("MCP_LEGACY_AUTH_SUNSET is set but is not in the future; Sunset header will not be sent");
    return;
  }
  sunsetInstantMs = parsedMs;
}

export function legacyDeprecationHeaders(now = Date.now()): Record<string, string> {
  const headers: Record<string, string> = { Deprecation: "true" };
  if (sunsetInstantMs !== null && sunsetInstantMs > now) {
    headers.Sunset = new Date(sunsetInstantMs).toUTCString();
  }
  return headers;
}