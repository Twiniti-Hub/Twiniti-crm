import type { Page } from "@playwright/test";
import {
  assertDevelopmentHexclaveProjectId,
  extractHexclaveProjectIdFromText,
  loadProductionBoundaries,
  referencesProductionHexclaveProject,
  resolveDevelopmentHexclaveProjectFromClientBundle
} from "./productionGuard";

export type HexclavePageObservation = {
  projectIds: string[];
  clientBundles: string[];
};

function recordHexclaveProjectIds(ids: Set<string>, value: string): void {
  if (!value.toLowerCase().includes("hexclave")) return;
  const projectId = extractHexclaveProjectIdFromText(value);
  if (projectId) ids.add(projectId);
}

export function observeHexclaveProjectIds(page: Page): () => HexclavePageObservation {
  const projectIds = new Set<string>();
  const clientBundles: string[] = [];
  const onRequest = (request: { url(): string; postData(): string | null }) => {
    recordHexclaveProjectIds(projectIds, request.url());
    const body = request.postData();
    if (body) recordHexclaveProjectIds(projectIds, body);
  };
  const onResponse = async (response: { url(): string; ok(): boolean; text(): Promise<string> }) => {
    if (!/\/assets\/index-[^/]+\.js(?:\?|$)/.test(response.url())) return;
    if (!response.ok()) return;
    try {
      clientBundles.push(await response.text());
    } catch {
      // Ignore aborted/interrupted script bodies; other evidence may still arrive.
    }
  };
  page.on("request", onRequest);
  page.on("response", (response) => {
    void onResponse(response);
  });
  return () => ({ projectIds: [...projectIds], clientBundles: [...clientBundles] });
}

export function delayMs(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

export function assertObservedHexclaveEvidence(observation: HexclavePageObservation): string {
  for (const bundle of observation.clientBundles) {
    const projectId = resolveDevelopmentHexclaveProjectFromClientBundle(bundle);
    if (projectId) return projectId;
  }

  for (const projectId of observation.projectIds) {
    assertDevelopmentHexclaveProjectId(projectId);
  }
  if (observation.projectIds.length > 0) {
    return observation.projectIds[0];
  }

  return "";
}

async function readHexclaveProjectIdFromLoadedBundle(page: Page): Promise<string | null> {
  const scriptSrc = await page
    .locator('script[type="module"][src*="/assets/index-"]')
    .first()
    .getAttribute("src")
    .catch(() => null);
  if (!scriptSrc) return null;

  const bundleUrl = new URL(scriptSrc, page.url()).toString();
  const response = await page.context().request.get(bundleUrl);
  if (!response.ok()) return null;

  return resolveDevelopmentHexclaveProjectFromClientBundle(await response.text());
}

export async function resolveDevelopmentHexclaveProjectWithRetry(
  readObservation: () => HexclavePageObservation,
  readBundle: () => Promise<string | null>,
  options: { timeoutMs?: number; sleep?: (ms: number) => Promise<void> } = {}
): Promise<string> {
  const timeoutMs = options.timeoutMs ?? 30_000;
  const sleep = options.sleep ?? delayMs;
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const projectId = assertObservedHexclaveEvidence(readObservation());
    if (projectId) return projectId;

    const fromBundle = await readBundle();
    if (fromBundle) return fromBundle;

    await sleep(200);
  }
  throw new Error(
    "E2E Hexclave guard: could not prove the page uses a Development Hexclave project from runtime evidence"
  );
}

export async function assertPageUsesDevelopmentHexclaveProject(
  page: Page,
  readObservation: () => HexclavePageObservation,
  options: { timeoutMs?: number } = {}
): Promise<string> {
  return resolveDevelopmentHexclaveProjectWithRetry(
    readObservation,
    () => readHexclaveProjectIdFromLoadedBundle(page),
    options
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