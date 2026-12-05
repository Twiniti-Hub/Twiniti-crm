const DEV_REGIONAL_APP_ORIGINS = [
  "https://twiniti-crm-dev-us.onrender.com",
  "https://twiniti-crm-dev-eu.onrender.com",
  "https://twiniti-crm-dev-uk.onrender.com"
] as const;

export type RegionalApiAllowlistConfig = {
  includeDevOrigins: boolean;
  regionalAppUrls: [
    string | undefined,
    string | undefined,
    string | undefined
  ];
};

function defaultAllowlistConfig(): RegionalApiAllowlistConfig {
  return {
    includeDevOrigins: Boolean(import.meta.env?.DEV),
    regionalAppUrls: [
      import.meta.env?.VITE_REGIONAL_APP_URL_US,
      import.meta.env?.VITE_REGIONAL_APP_URL_EU,
      import.meta.env?.VITE_REGIONAL_APP_URL_UK
    ]
  };
}

function originsFromRegionalUrls(
  urls: RegionalApiAllowlistConfig["regionalAppUrls"]
): string[] {
  const origins: string[] = [];
  for (const raw of urls) {
    if (typeof raw !== "string" || !raw.trim()) continue;
    try {
      origins.push(new URL(raw.trim()).origin);
    } catch {
      // ignore malformed build-time config
    }
  }
  return origins;
}

export function allowedRegionalApiOrigins(
  config: RegionalApiAllowlistConfig = defaultAllowlistConfig()
): ReadonlySet<string> {
  const origins = originsFromRegionalUrls(config.regionalAppUrls);
  if (config.includeDevOrigins) {
    return new Set([...DEV_REGIONAL_APP_ORIGINS, ...origins]);
  }
  return new Set(origins);
}

export function normalizeRegionalApiBase(
  base: string,
  config: RegionalApiAllowlistConfig = defaultAllowlistConfig()
): string | null {
  try {
    const url = new URL(base);
    if (!allowedRegionalApiOrigins(config).has(url.origin)) return null;
    return url.origin;
  } catch {
    return null;
  }
}