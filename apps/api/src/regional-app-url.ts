import type { AppEnv } from "@twiniti/config";
import type { RegionCode } from "@twiniti/contracts";

function trimUrl(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  if (!trimmed) return undefined;
  return trimmed.replace(/\/+$/, "");
}

export function regionalAppBaseUrl(env: AppEnv, region: RegionCode): string | null {
  const byRegion: Record<RegionCode, string | undefined> = {
    us: trimUrl(env.REGIONAL_APP_URL_US) ?? (env.REGION_CODE === "us" ? trimUrl(env.REGIONAL_APP_URL) : undefined),
    eu: trimUrl(env.REGIONAL_APP_URL_EU) ?? (env.REGION_CODE === "eu" ? trimUrl(env.REGIONAL_APP_URL) : undefined),
    uk: trimUrl(env.REGIONAL_APP_URL_UK) ?? (env.REGION_CODE === "uk" ? trimUrl(env.REGIONAL_APP_URL) : undefined)
  };
  return byRegion[region] ?? null;
}