import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import type { BrowserContext, Request } from "@playwright/test";

export type ProductionBoundaries = {
  hexclaveProductionProjectId: string;
  hexclaveDevelopmentProjectIds: string[];
  productionDeniedHostnames: string[];
  developmentAllowedHostnames: string[];
};

function resolveBoundariesPath(): string {
  const candidates = [
    path.join(process.cwd(), "config/e2e-production-boundaries.json"),
    path.resolve(process.cwd(), "../config/e2e-production-boundaries.json"),
    path.resolve(process.cwd(), "../../config/e2e-production-boundaries.json")
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      return candidate;
    }
  }
  throw new Error(
    `Missing config/e2e-production-boundaries.json (cwd=${process.cwd()})`
  );
}

export function loadProductionBoundaries(): ProductionBoundaries {
  const raw = JSON.parse(readFileSync(resolveBoundariesPath(), "utf8")) as ProductionBoundaries;
  if (!raw.hexclaveProductionProjectId?.trim()) {
    throw new Error("e2e-production-boundaries.json requires hexclaveProductionProjectId");
  }
  if (!Array.isArray(raw.hexclaveDevelopmentProjectIds) || raw.hexclaveDevelopmentProjectIds.length === 0) {
    throw new Error("e2e-production-boundaries.json requires hexclaveDevelopmentProjectIds");
  }
  return raw;
}

export function normalizeHostname(hostname: string): string {
  return hostname.trim().toLowerCase().replace(/\.$/, "");
}

export function isProductionDeniedHostname(hostname: string, boundaries = loadProductionBoundaries()): boolean {
  const host = normalizeHostname(hostname);
  if (!host) return false;
  if (boundaries.productionDeniedHostnames.map(normalizeHostname).includes(host)) {
    return true;
  }
  return host === "loop.twiniti.ai" || host.endsWith(".loop.twiniti.ai");
}

export function isDevelopmentAllowedHostname(hostname: string, boundaries = loadProductionBoundaries()): boolean {
  const host = normalizeHostname(hostname);
  return boundaries.developmentAllowedHostnames.map(normalizeHostname).includes(host);
}

export function referencesProductionHexclaveProject(
  value: string,
  boundaries = loadProductionBoundaries()
): boolean {
  const marker = boundaries.hexclaveProductionProjectId.trim().toLowerCase();
  return value.toLowerCase().includes(marker);
}

const HEXCLAVE_PROJECT_UUID =
  /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

export function extractHexclaveProjectIdFromText(value: string): string | null {
  const match = value.match(HEXCLAVE_PROJECT_UUID);
  return match ? match[0].toLowerCase() : null;
}

export function isAllowedDevelopmentHexclaveProjectId(
  projectId: string,
  boundaries = loadProductionBoundaries()
): boolean {
  const normalized = projectId.trim().toLowerCase();
  if (!normalized || referencesProductionHexclaveProject(normalized, boundaries)) {
    return false;
  }
  const allowlist = boundaries.hexclaveDevelopmentProjectIds.map((id) => id.trim().toLowerCase());
  return allowlist.includes(normalized);
}

export function resolveDevelopmentHexclaveProjectFromClientBundle(
  bundle: string,
  boundaries = loadProductionBoundaries()
): string | null {
  if (referencesProductionHexclaveProject(bundle, boundaries)) {
    throw new Error("E2E Hexclave guard blocked production project marker in client bundle");
  }
  const lower = bundle.toLowerCase();
  for (const id of boundaries.hexclaveDevelopmentProjectIds) {
    if (lower.includes(id.trim().toLowerCase())) {
      return id;
    }
  }
  return null;
}

export function assertDevelopmentHexclaveProjectId(
  projectId: string,
  boundaries = loadProductionBoundaries()
): void {
  const normalized = projectId.trim();
  if (!normalized) {
    throw new Error("E2E Hexclave guard: missing project id evidence");
  }
  if (referencesProductionHexclaveProject(normalized, boundaries)) {
    throw new Error(`E2E Hexclave guard blocked production project ${normalized}`);
  }
  if (!isAllowedDevelopmentHexclaveProjectId(normalized, boundaries)) {
    throw new Error(
      `E2E Hexclave guard: project ${normalized} is not an allowed Development Hexclave project`
    );
  }
}

export function productionGuardViolationForUrl(urlString: string): string | null {
  let url: URL;
  try {
    url = new URL(urlString);
  } catch {
    return null;
  }
  if (isProductionDeniedHostname(url.hostname)) {
    return `E2E production guard blocked URL host ${url.hostname}`;
  }
  if (referencesProductionHexclaveProject(urlString)) {
    return "E2E production guard blocked URL referencing the production Hexclave project";
  }
  return null;
}

export function productionGuardViolationForRequest(request: Request): string | null {
  const urlViolation = productionGuardViolationForUrl(request.url());
  if (urlViolation) return urlViolation;

  for (const [key, value] of Object.entries(request.headers())) {
    if (referencesProductionHexclaveProject(`${key}:${value}`)) {
      return "E2E production guard blocked request headers referencing the production Hexclave project";
    }
  }

  const body = request.postData();
  if (body && referencesProductionHexclaveProject(body)) {
    return "E2E production guard blocked request body referencing the production Hexclave project";
  }

  return null;
}

export class E2EProductionGuardError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "E2EProductionGuardError";
  }
}

export async function installProductionGuard(context: BrowserContext): Promise<void> {
  await context.route("**/*", async (route) => {
    const violation = productionGuardViolationForRequest(route.request());
    if (violation) {
      await route.abort("blockedbyclient");
      return;
    }
    await route.continue();
  });

  context.on("page", (page) => {
    page.on("framenavigated", (frame) => {
      if (frame.parentFrame()) return;
      const violation = productionGuardViolationForUrl(frame.url());
      if (violation) {
        throw new E2EProductionGuardError(violation);
      }
    });
  });
}

export function assertDevelopmentE2eRegionalApiUrl(rawBaseUrl: string | undefined): string {
  const trimmed = rawBaseUrl?.trim();
  if (!trimmed) {
    throw new Error("E2E regional API URL must be set before calling the regional CRM API");
  }
  let host: string;
  try {
    host = new URL(trimmed).hostname;
  } catch {
    throw new Error(`E2E regional API URL is not a valid URL: ${trimmed}`);
  }
  if (isProductionDeniedHostname(host)) {
    throw new Error(`E2E regional API URL points at production host ${host}`);
  }
  if (!isDevelopmentAllowedHostname(host)) {
    throw new Error(
      `E2E regional API URL host ${host} is not in the Development allowlist (loop-dev or dev onrender origins)`
    );
  }
  return trimmed.replace(/\/$/, "");
}

export function assertDevelopmentE2eBaseUrl(rawBaseUrl: string | undefined): void {
  const trimmed = rawBaseUrl?.trim();
  if (!trimmed) {
    throw new Error("E2E_BASE_URL must be set to a Development host before running Playwright");
  }
  let host: string;
  try {
    host = new URL(trimmed).hostname;
  } catch {
    throw new Error(`E2E_BASE_URL is not a valid URL: ${trimmed}`);
  }
  if (isProductionDeniedHostname(host)) {
    throw new Error(`E2E_BASE_URL points at production host ${host}`);
  }
  if (!isDevelopmentAllowedHostname(host)) {
    throw new Error(
      `E2E_BASE_URL host ${host} is not in the Development allowlist (loop-dev or dev onrender origins)`
    );
  }
}

/** Regional CRM API health used to warm the cell Playwright hits (not the router-only /health). */
export function resolveDevelopmentCrmHealthUrl(rawBaseUrl: string): string {
  assertDevelopmentE2eBaseUrl(rawBaseUrl);
  const base = new URL(rawBaseUrl.endsWith("/") ? rawBaseUrl : `${rawBaseUrl}/`);
  const host = normalizeHostname(base.hostname);

  if (host === "loop-dev.twiniti.ai") {
    return "https://twiniti-crm-dev-us.onrender.com/health";
  }

  if (host.startsWith("twiniti-crm-dev-") && host.endsWith(".onrender.com")) {
    return new URL("/health", base).toString();
  }

  return new URL("/health", base).toString();
}

export function developmentCrmHealthLooksReady(responseBody: string): boolean {
  return /"status"\s*:\s*"ok"|"ok"\s*:\s*true/.test(responseBody)
    && /twiniti-crm-api|regionCode/.test(responseBody);
}