import { z } from "zod";
import { regionCodeSchema, type RegionCode } from "@twiniti/contracts";

const optionalUrl = z.string().url().optional().or(z.literal(""));
export const deploymentEnvironmentSchema = z.enum(["development", "production"]);
export type DeploymentEnvironment = z.infer<typeof deploymentEnvironmentSchema>;

export const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DEPLOYMENT_ENV: deploymentEnvironmentSchema.default("development"),
  PORT: z.coerce.number().int().positive().default(4000),
  WEB_ORIGIN: z.string().default("http://localhost:5173"),
  DATABASE_URL: z.string().optional().default(""),
  DATABASE_URL_Dev_US: z.string().optional().default(""),
  DATABASE_URL_Dev_EU: z.string().optional().default(""),
  DATABASE_URL_Dev_UK: z.string().optional().default(""),
  DATABASE_URL_Prod_US: z.string().optional().default(""),
  DATABASE_URL_Prod_EU: z.string().optional().default(""),
  DATABASE_URL_Prod_UK: z.string().optional().default(""),
  // Deprecated aliases retained for one transition cycle.
  DATABASE_URL_EU: z.string().optional().default(""),
  DATABASE_URL_UK: z.string().optional().default(""),
  REGION_CODE: regionCodeSchema.default("us"),
  REGIONAL_APP_URL: optionalUrl,
  REGIONAL_APP_URL_US: optionalUrl,
  REGIONAL_APP_URL_EU: optionalUrl,
  REGIONAL_APP_URL_UK: optionalUrl,
  HEXCLAVE_BASE_URL: optionalUrl,
  HEXCLAVE_PROJECT_ID: z.string().optional().default(""),
  HEXCLAVE_SECRET_SERVER_KEY: z.string().optional().default(""),
  VITE_HEXCLAVE_PROJECT_ID: z.string().optional().default(""),
  RESEND_CREDENTIAL_ENCRYPTION_KEY: z.string().optional().default(""),
  WV_CREDENTIAL_ENCRYPTION_KEY: z.string().optional().default(""),
  CONTACT_SYNC_ENABLED: z.enum(["true", "false"]).default("false").transform((value) => value === "true"),
  CONTACT_SYNC_ENCRYPTION_KEY: z.string().optional().default(""),
  GOOGLE_CONTACTS_CLIENT_ID: z.string().optional().default(""),
  GOOGLE_CONTACTS_CLIENT_SECRET: z.string().optional().default(""),
  GOOGLE_CONTACTS_REDIRECT_URI: optionalUrl,
  // Shared platform Resend API key (Render common env group) for operational alerts.
  RESEND_API_KEY: z.string().optional().default(""),
  PLATFORM_EMAIL_FROM: z.string().optional().default("Twiniti Loop <noreply@crm.twiniti.ai>"),
  SUPPORT_EMAIL: z.string().email().optional().default("support@twiniti.ai"),
  STRIPE_SECRET_KEY: z.string().optional().default(""),
  STRIPE_WEBHOOK_SECRET: z.string().optional().default(""),
  STRIPE_PRICE_ID: z.string().optional().default(""),
  /** Monthly Price for personal workspaces (standard). Falls back to STRIPE_PRICE_ID when unset in non-production. */
  STRIPE_PERSONAL_PRICE_ID: z.string().optional().default(""),
  /** Discounted monthly Price when the payer has an active company membership. */
  STRIPE_PERSONAL_ORG_MEMBER_PRICE_ID: z.string().optional().default(""),
  STRIPE_TRIAL_PERIOD_DAYS: z.coerce.number().int().min(0).max(730).default(7),
  STRIPE_BILLING_PORTAL_CONFIGURATION_ID: z.string().optional().default(""),
  LICENSE_API_URL: optionalUrl,
  LICENSE_API_API_KEY: z.string().optional().default(""),
  LICENSE_API_PRODUCT_CODE: z.string().trim().min(1).default("twiniti-loop"),
  LICENSE_API_PLAN_CODE: z.string().trim().min(1).default("standard"),
  LICENSE_API_GRACE_PERIOD_DAYS: z.coerce.number().int().min(0).max(90).default(7),
  LICENSE_API_REQUEST_TIMEOUT_MS: z.coerce.number().int().min(250).max(30_000).default(5_000),
  LICENSE_API_CACHE_TTL_MS: z.coerce.number().int().min(0).max(60_000).default(15_000),
  LICENSE_API_PROVISION_PATH: z.string().default("/api/v1/integrations/twiniti-crm/provision"),
  LICENSE_API_AGENT_PROVISION_PATH: z.string().default("/api/v1/integrations/twiniti-crm/agent/provision"),
  LICENSE_API_AGENT_REVOKE_PATH: z.string().default("/api/v1/integrations/twiniti-crm/agent/revoke"),
  LICENSE_API_SYNC_PATH: z.string().default("/api/v1/integrations/twiniti-crm/subscription"),
  LICENSE_API_CHECK_PATH: z.string().default("/api/v1/integrations/twiniti-crm/license/check"),
  LICENSE_API_REQUIRED: z.enum(["true", "false"]).default("false").transform((value) => value === "true"),
  // Non-production only: treat orgs as trialing for License_API gating (see isLicenseDevAutoTrialEnabled).
  LICENSE_DEV_AUTO_TRIAL: z.enum(["true", "false"]).default("false").transform((value) => value === "true"),
  BOOTSTRAP_ORG_NAME: z.string().default("Twiniti"),
  BOOTSTRAP_OWNER_SUBJECT: z.string().optional().default(""),
  SUPER_ADMIN_EMAILS: z.string().default("george.broadbent@twiniti.ai"),
  AUTH_DISABLED: z
    .enum(["true", "false"])
    .default("false")
    .transform((value) => value === "true"),
  /** GA4 Measurement ID for server-side funnel events (same property as VITE_GOOGLE_ANALYTICS_ID in prod). */
  GA4_MEASUREMENT_ID: z.string().optional().default(""),
  /** GA4 Measurement Protocol API secret from the GA4 stream settings. */
  GA4_API_SECRET: z.string().optional().default(""),
  /** Optional GA4 event param (e.g. internal, agent_run) so dev and smoke traffic is filterable. */
  GA4_TRAFFIC_TYPE: z.string().optional().default(""),
  MCP_GATEWAY_INTERNAL_SECRET: z.string().min(16).optional().default(""),
  MCP_GATEWAY_OAUTH_ISSUER: optionalUrl,
  MCP_GATEWAY_OAUTH_JWKS_URL: optionalUrl
});

export type AppEnv = z.infer<typeof envSchema>;

type RegionalDatabaseEnvironment = Pick<
  AppEnv,
  | "DEPLOYMENT_ENV"
  | "DATABASE_URL"
  | "DATABASE_URL_Dev_US"
  | "DATABASE_URL_Dev_EU"
  | "DATABASE_URL_Dev_UK"
  | "DATABASE_URL_Prod_US"
  | "DATABASE_URL_Prod_EU"
  | "DATABASE_URL_Prod_UK"
  | "DATABASE_URL_EU"
  | "DATABASE_URL_UK"
>;

export function regionalDatabaseUrl(env: RegionalDatabaseEnvironment, region: RegionCode) {
  if (env.DEPLOYMENT_ENV === "production") {
    if (region === "eu") return env.DATABASE_URL_Prod_EU || env.DATABASE_URL;
    if (region === "uk") return env.DATABASE_URL_Prod_UK || env.DATABASE_URL;
    return env.DATABASE_URL_Prod_US || env.DATABASE_URL;
  }
  if (region === "eu") return env.DATABASE_URL_Dev_EU || env.DATABASE_URL_EU || env.DATABASE_URL;
  if (region === "uk") return env.DATABASE_URL_Dev_UK || env.DATABASE_URL_UK || env.DATABASE_URL;
  return env.DATABASE_URL_Dev_US || env.DATABASE_URL;
}

export function regionalDatabaseUrls(env: RegionalDatabaseEnvironment): Record<RegionCode, string> {
  return {
    us: regionalDatabaseUrl(env, "us"),
    eu: regionalDatabaseUrl(env, "eu"),
    uk: regionalDatabaseUrl(env, "uk")
  };
}

export function parseSuperAdminEmails(value: string): string[] {
  return value
    .split(",")
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean);
}

export function isSuperAdminEmail(email: string | null | undefined, env: Pick<AppEnv, "SUPER_ADMIN_EMAILS">): boolean {
  if (!email) return false;
  return parseSuperAdminEmails(env.SUPER_ADMIN_EMAILS).includes(email.trim().toLowerCase());
}

/** Dev/staging license gate bypass; never active when DEPLOYMENT_ENV is production. */
export function isLicenseDevAutoTrialEnabled(
  env: Pick<AppEnv, "DEPLOYMENT_ENV" | "LICENSE_DEV_AUTO_TRIAL">
): boolean {
  if (env.DEPLOYMENT_ENV === "production") return false;
  return env.LICENSE_DEV_AUTO_TRIAL;
}

export function hasHexclaveServerConfiguration(
  env: Pick<AppEnv, "AUTH_DISABLED" | "HEXCLAVE_PROJECT_ID" | "HEXCLAVE_SECRET_SERVER_KEY">
) {
  return !env.AUTH_DISABLED && Boolean(env.HEXCLAVE_PROJECT_ID && env.HEXCLAVE_SECRET_SERVER_KEY);
}

export function loadEnv(source: NodeJS.ProcessEnv = process.env): AppEnv {
  const parsed = envSchema.safeParse({
    ...source,
    DEPLOYMENT_ENV: source.DEPLOYMENT_ENV
      ?? (source.NODE_ENV === "production" ? "production" : "development")
  });
  if (!parsed.success) {
    const details = parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`).join("; ");
    throw new Error(`Invalid environment: ${details}`);
  }
  return parsed.data;
}

export function assertProductionApiConfiguration(env: AppEnv) {
  // Render runs both development and production services with NODE_ENV=production
  // so the runtime uses production semantics. DEPLOYMENT_ENV is the data and
  // infrastructure boundary that determines which regional database contract
  // must be enforced.
  if (env.NODE_ENV === "production" && /^https?:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/i.test(env.WEB_ORIGIN)) {
    throw new Error("Hosted API requires a public WEB_ORIGIN; localhost callbacks are not allowed");
  }
  if (env.DEPLOYMENT_ENV !== "production") return;
  if (env.AUTH_DISABLED || !env.HEXCLAVE_PROJECT_ID || !env.HEXCLAVE_SECRET_SERVER_KEY) {
    throw new Error("Production API requires Hexclave server authentication, project ID, and AUTH_DISABLED=false");
  }
  if (!env.VITE_HEXCLAVE_PROJECT_ID) {
    throw new Error("Production API requires VITE_HEXCLAVE_PROJECT_ID for the browser auth client");
  }
  if (env.HEXCLAVE_PROJECT_ID !== env.VITE_HEXCLAVE_PROJECT_ID) {
    throw new Error("Production API Hexclave project ID must match VITE_HEXCLAVE_PROJECT_ID");
  }
  for (const key of [
    "STRIPE_SECRET_KEY",
    "STRIPE_WEBHOOK_SECRET",
    "STRIPE_PRICE_ID",
    "STRIPE_PERSONAL_PRICE_ID"
  ] as const) {
    if (!env[key]) throw new Error(`Production API requires ${key}`);
  }
  const productionDatabaseKey = `DATABASE_URL_Prod_${env.REGION_CODE.toUpperCase()}` as
    | "DATABASE_URL_Prod_US"
    | "DATABASE_URL_Prod_EU"
    | "DATABASE_URL_Prod_UK";
  if (!env[productionDatabaseKey] && !env.DATABASE_URL) {
    throw new Error(`Production API requires ${productionDatabaseKey}`);
  }
  if (!env.LICENSE_API_URL || !env.LICENSE_API_API_KEY) {
    throw new Error("Production API requires License_API URL and API key");
  }
  if (env.LICENSE_DEV_AUTO_TRIAL) {
    throw new Error("Production API forbids LICENSE_DEV_AUTO_TRIAL");
  }
}
