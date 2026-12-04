import { z } from "zod";
import { BACKEND_IDS, REGION_CODES, type BackendId, type RegionCode } from "./types.js";

function parseEnabledBackends(value: string | undefined): BackendId[] {
  if (!value?.trim()) return ["loop", "nt"];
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
  DEFAULT_REGION: z.enum(REGION_CODES).default("us"),
  ENABLED_BACKENDS: z.string().optional(),
  LOOP_MCP_URL_US: z.string().url(),
  LOOP_MCP_URL_EU: z.string().url(),
  LOOP_MCP_URL_UK: z.string().url(),
  NT_MCP_URL_US: z.string().url().optional(),
  NT_MCP_URL_EU: z.string().url().optional(),
  NT_MCP_URL_UK: z.string().url().optional(),
  MCP_BACKEND_TIMEOUT_MS: z.coerce.number().int().positive().default(30_000)
});

export type GatewayEnv = z.infer<typeof envSchema> & {
  enabledBackends: BackendId[];
  loopUrls: Record<RegionCode, string>;
  ntUrls: Partial<Record<RegionCode, string>>;
};

export function loadGatewayEnv(source: NodeJS.ProcessEnv = process.env): GatewayEnv {
  const raw = envSchema.parse(source);
  const enabledBackends = parseEnabledBackends(raw.ENABLED_BACKENDS);
  const loopUrls: Record<RegionCode, string> = {
    us: raw.LOOP_MCP_URL_US,
    eu: raw.LOOP_MCP_URL_EU,
    uk: raw.LOOP_MCP_URL_UK
  };
  const ntUrls: Partial<Record<RegionCode, string>> = {};
  if (raw.NT_MCP_URL_US) ntUrls.us = raw.NT_MCP_URL_US;
  if (raw.NT_MCP_URL_EU) ntUrls.eu = raw.NT_MCP_URL_EU;
  if (raw.NT_MCP_URL_UK) ntUrls.uk = raw.NT_MCP_URL_UK;

  if (raw.DEPLOYMENT_ENV === "production" && !raw.MCP_GATEWAY_BEARER_TOKEN) {
    throw new Error("MCP_GATEWAY_BEARER_TOKEN is required when DEPLOYMENT_ENV=production");
  }

  for (const backend of enabledBackends) {
    if (backend === "nt") {
      const missing = REGION_CODES.filter((region) => !ntUrls[region]);
      if (missing.length === REGION_CODES.length) {
        throw new Error("Needful Things backend enabled but no NT_MCP_URL_* variables are set");
      }
    }
  }

  return { ...raw, enabledBackends, loopUrls, ntUrls };
}