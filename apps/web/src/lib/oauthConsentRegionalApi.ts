const DEV_REGIONAL_APP_ORIGINS = [
  "https://twiniti-crm-dev-us.onrender.com",
  "https://twiniti-crm-dev-eu.onrender.com",
  "https://twiniti-crm-dev-uk.onrender.com"
] as const;

function originsFromEnv(): string[] {
  const values = [
    import.meta.env?.VITE_REGIONAL_APP_URL_US,
    import.meta.env?.VITE_REGIONAL_APP_URL_EU,
    import.meta.env?.VITE_REGIONAL_APP_URL_UK
  ];
  const origins: string[] = [];
  for (const raw of values) {
    if (typeof raw !== "string" || !raw.trim()) continue;
    try {
      origins.push(new URL(raw.trim()).origin);
    } catch {
      // ignore malformed build-time config
    }
  }
  return origins;
}

export function allowedRegionalApiOrigins(): ReadonlySet<string> {
  return new Set([...DEV_REGIONAL_APP_ORIGINS, ...originsFromEnv()]);
}

export function normalizeRegionalApiBase(base: string): string | null {
  try {
    const url = new URL(base);
    if (!allowedRegionalApiOrigins().has(url.origin)) return null;
    return url.origin;
  } catch {
    return null;
  }
}