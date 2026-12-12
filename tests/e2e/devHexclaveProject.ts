import type { Page } from "@playwright/test";
import {
  assertDevelopmentHexclaveProjectId,
  extractHexclaveProjectIdFromText,
  loadProductionBoundaries,
  referencesProductionHexclaveProject
} from "./productionGuard";

function recordHexclaveProjectIds(ids: Set<string>, value: string): void {
  if (!value.toLowerCase().includes("hexclave")) return;
  const projectId = extractHexclaveProjectIdFromText(value);
  if (projectId) ids.add(projectId);
}

function recordDevelopmentProjectIdsFromBundle(ids: Set<string>, bundle: string): void {
  const boundaries = loadProductionBoundaries();
  const lower = bundle.toLowerCase();
  for (const id of boundaries.hexclaveDevelopmentProjectIds) {
    if (lower.includes(id.toLowerCase())) ids.add(id.toLowerCase());
  }
}

export function observeHexclaveProjectIds(page: Page): () => string[] {
  const ids = new Set<string>();
  const onRequest = (request: { url(): string; postData(): string | null }) => {
    recordHexclaveProjectIds(ids, request.url());
    const body = request.postData();
    if (body) recordHexclaveProjectIds(ids, body);
  };
  const onResponse = async (response: { url(): string; ok(): boolean; text(): Promise<string> }) => {
    if (!/\/assets\/index-[^/]+\.js(?:\?|$)/.test(response.url())) return;
    if (!response.ok()) return;
    try {
      recordDevelopmentProjectIdsFromBundle(ids, await response.text());
    } catch {
      // Ignore aborted/interrupted script bodies; other evidence may still arrive.
    }
  };
  page.on("request", onRequest);
  page.on("response", (response) => {
    void onResponse(response);
  });
  return () => [...ids];
}

async function readHexclaveProjectIdFromLoadedBundle(page: Page): Promise<string | null> {
  const boundaries = loadProductionBoundaries();
  const devIds = boundaries.hexclaveDevelopmentProjectIds;
  const prodMarker = boundaries.hexclaveProductionProjectId.trim().toLowerCase();

  const scriptSrc = await page
    .locator('script[type="module"][src*="/assets/index-"]')
    .first()
    .getAttribute("src")
    .catch(() => null);
  if (!scriptSrc) return null;

  const bundleUrl = new URL(scriptSrc, page.url()).toString();
  const response = await page.context().request.get(bundleUrl);
  if (!response.ok()) return null;

  const bundle = await response.text();
  const lower = bundle.toLowerCase();
  for (const id of devIds) {
    if (lower.includes(id.toLowerCase())) return id;
  }
  if (lower.includes(prodMarker)) {
    return `__production__:${prodMarker}`;
  }
  return null;
}

export async function assertPageUsesDevelopmentHexclaveProject(
  page: Page,
  readObservedIds: () => string[],
  options: { timeoutMs?: number } = {}
): Promise<string> {
  const timeoutMs = options.timeoutMs ?? 30_000;
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const observed = readObservedIds();
    if (observed.length > 0) {
      for (const projectId of observed) {
        assertDevelopmentHexclaveProjectId(projectId);
      }
      return observed[0];
    }

    const fromBundle = await readHexclaveProjectIdFromLoadedBundle(page);
    if (fromBundle?.startsWith("__production__:")) {
      throw new Error(
        `E2E Hexclave guard blocked production project marker in the loaded client bundle (${fromBundle.slice("__production__:".length)})`
      );
    }
    if (fromBundle) {
      assertDevelopmentHexclaveProjectId(fromBundle);
      return fromBundle;
    }

    await page.waitForTimeout(200);
  }
  throw new Error(
    "E2E Hexclave guard: could not prove the page uses a Development Hexclave project from runtime evidence"
  );
}

export function assertDevelopmentHexclaveProjectEvidence(text: string): void {
  if (referencesProductionHexclaveProject(text)) {
    throw new Error("E2E Hexclave guard blocked production project marker");
  }
  const projectId = extractHexclaveProjectIdFromText(text);
  if (!projectId) {
    throw new Error("E2E Hexclave guard: missing Hexclave project id in evidence");
  }
  assertDevelopmentHexclaveProjectId(projectId);
}