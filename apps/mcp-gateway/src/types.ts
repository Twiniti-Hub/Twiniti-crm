export const REGION_CODES = ["us", "eu", "uk"] as const;
export type RegionCode = (typeof REGION_CODES)[number];

export const BACKEND_IDS = ["loop", "nt"] as const;
export type BackendId = (typeof BACKEND_IDS)[number];

export type BackendTool = {
  name: string;
  description?: string;
  inputSchema?: Record<string, unknown>;
};

export type GatewayRequestContext = {
  region: RegionCode;
  backendAuth: Partial<Record<BackendId, string>>;
};