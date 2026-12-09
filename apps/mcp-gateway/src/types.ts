export const REGION_CODES = ["us", "eu", "uk"] as const;
export type RegionCode = (typeof REGION_CODES)[number];

export const BACKEND_IDS = ["loop"] as const;
export type BackendId = (typeof BACKEND_IDS)[number];

export type BackendTool = {
  name: string;
  description?: string;
  inputSchema?: Record<string, unknown>;
  annotations?: Record<string, unknown>;
  _meta?: Record<string, unknown>;
};

export type GatewayAuthMode = "legacy" | "oauth";

export type GatewayOAuthContext = {
  grantId: string;
  clientId: string;
  scopes: string[];
  region: RegionCode;
  rawAccessToken: string;
};

export type GatewayRequestContext = {
  region: RegionCode;
  backendAuth: Partial<Record<BackendId, string>>;
  authMode: GatewayAuthMode;
  oauth?: GatewayOAuthContext;
  clientBearer?: string;
};