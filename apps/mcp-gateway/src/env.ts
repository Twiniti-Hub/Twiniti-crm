import { z } from "zod";
import { BACKEND_IDS, REGION_CODES, type BackendId, type RegionCode } from "./types.js";

function parseEnabledBackends(value: string | undefined): BackendId[] {
  if (!value?.trim()) return ["loop"];
  const parsed = value
    .split(",")
    .map((part) => part.trim().toLowerCase())
    .filter(Boolean);
  const ids: BackendId[] = [];
  for (const part of parsed) {
    if (!BACKEND_IDS.includes(part as BackendId)) {
      throw new Error(`Unknown MCP backend "${part}". Allowed: ${BACKEND_IDS.join(", ")}`);
    }
    if (!ids.includes(part as BackendId)) ids.push(part as BackendId);
  }
  return ids;
}

const envSchema = z.object({
  PORT: z.coerce.number().int().positive().default(10000),
  DEPLOYMENT_ENV: z.enum(["development", "production"]).default("development"),
  MCP_GATEWAY_BEARER_TOKEN: z.string().min(16).optional(),
  MCP_GATEWAY_INTERNAL_SECRET: z.string().min(16).optional(),
  REGION_LOOKUP_CACHE_TTL_MS: z.coerce.number().int().positive().max(300_000).default(60_000),
  REGION_LOOKUP_TIMEOUT_MS: z.coerce.number().int().positive().max(30_000).default(3_000),
  ENABLED_BACKENDS: z.string().optional(),
  LOOP_MCP_URL_US: z.string().url(),
  LOOP_MCP_URL_EU: z.string().url(),
  LOOP_MCP_URL_UK: z.string().url(),
  MCP_BACKEND_TIMEOUT_MS: z.coerce.number().int().positive().default(30_000),
  MCP_OAUTH_ISSUER: z.string().url().optional(),
  MCP_OAUTH_RESOURCE: z.string().url().optional(),
  MCP_OAUTH_CONSENT_URL: z.string().url().optional(),
  MCP_OAUTH_SIGNING_PRIVATE_JWK: z.string().optional(),
  MCP_OAUTH_SIGNING_KID: z.string().optional(),
  MCP_OAUTH_ACCESS_TOKEN_TTL_SECONDS: z.coerce.number().int().positive().max(3600).default(900),
  MCP_OAUTH_CONSENT_REQUEST_TTL_SECONDS: z.coerce.number().int().positive().max(3600).default(600),
  MCP_OAUTH_ASSERTION_TTL_SECONDS: z.coerce.number().int().positive().max(300).default(60),
  OPENAI_APPS_CHALLENGE_TOKEN: z.string().optional(),
  MCP_OAUTH_LEGACY_SUNSET_HTTP_DATE: z.string().optional()
});

export type GatewayEnv = z.infer<typeof envSchema> & {
  enabledBackends: BackendId[];
  loopUrls: Record<RegionCode, string>;
  MCP_OAUTH_ISSUER: string;
  MCP_OAUTH_RESOURCE: string;
  MCP_OAUTH_CONSENT_URL: string;
};

export function loadGatewayEnv(source: NodeJS.ProcessEnv = process.env): GatewayEnv {
  const raw = envSchema.parse(source);
  const enabledBackends = parseEnabledBackends(raw.ENABLED_BACKENDS);
  const loopUrls: Record<RegionCode, string> = {
    us: raw.LOOP_MCP_URL_US,
    eu: raw.LOOP_MCP_URL_EU,
    uk: raw.LOOP_MCP_URL_UK
  };

  if (raw.DEPLOYMENT_ENV === "production" && !raw.MCP_GATEWAY_BEARER_TOKEN) {
    throw new Error("MCP_GATEWAY_BEARER_TOKEN is required when DEPLOYMENT_ENV=production");
  }
  if (raw.DEPLOYMENT_ENV === "production" && !raw.MCP_GATEWAY_INTERNAL_SECRET) {
    throw new Error("MCP_GATEWAY_INTERNAL_SECRET is required when DEPLOYMENT_ENV=production");
  }
  if (raw.DEPLOYMENT_ENV === "production") {
    if (!raw.MCP_OAUTH_SIGNING_PRIVATE_JWK) {
      throw new Error("MCP_OAUTH_SIGNING_PRIVATE_JWK is required when DEPLOYMENT_ENV=production");
    }
    if (!raw.MCP_OAUTH_SIGNING_KID) {
      throw new Error("MCP_OAUTH_SIGNING_KID is required when DEPLOYMENT_ENV=production");
    }
    if (!raw.MCP_OAUTH_ISSUER) {
      throw new Error("MCP_OAUTH_ISSUER is required when DEPLOYMENT_ENV=production");
    }
    if (!raw.MCP_OAUTH_RESOURCE) {
      throw new Error("MCP_OAUTH_RESOURCE is required when DEPLOYMENT_ENV=production");
    }
    if (!raw.MCP_OAUTH_CONSENT_URL) {
      throw new Error("MCP_OAUTH_CONSENT_URL is required when DEPLOYMENT_ENV=production");
    }
    const productionIssuer = new URL(raw.MCP_OAUTH_ISSUER);
    if (productionIssuer.hostname === "127.0.0.1" || productionIssuer.hostname === "localhost") {
      throw new Error("MCP_OAUTH_ISSUER must not use a loopback host when DEPLOYMENT_ENV=production");
    }
  }

  const issuer = raw.MCP_OAUTH_ISSUER ?? "http://127.0.0.1:10000";
  const resource = raw.MCP_OAUTH_RESOURCE ?? issuer;
  const consentUrl = raw.MCP_OAUTH_CONSENT_URL ?? "http://127.0.0.1:5173/oauth/consent";

  return {
    ...raw,
    enabledBackends,
    loopUrls,
    MCP_OAUTH_ISSUER: issuer,
    MCP_OAUTH_RESOURCE: resource,
    MCP_OAUTH_CONSENT_URL: consentUrl
  };
}