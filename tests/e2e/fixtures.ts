import { test as base, expect, type Page } from "@playwright/test";
import { installProductionGuard } from "./productionGuard";

export function workspaceNavigation(page: Page) {
  return page.getByRole("navigation", { name: "Workspace navigation" });
}

async function waitForAuthenticatedShell(page: Page) {
  await expect(page).not.toHaveURL(/\/sign-in(?:[/?#]|$)/, { timeout: 60_000 });

  const analyticsAllow = page.getByRole("button", { name: /Allow analytics|Decline/i });
  if (await analyticsAllow.first().isVisible().catch(() => false)) {
    await analyticsAllow.filter({ hasText: /Decline/i }).click().catch(() => undefined);
  }

  const marketingNav = page.getByRole("navigation", { name: "Primary navigation" });
  await expect(marketingNav).not.toBeVisible({ timeout: 15_000 });

  const retryWorkspace = page.getByRole("button", { name: "Retry loading workspace" });
  for (let attempt = 0; attempt < 3; attempt += 1) {
    if (!(await retryWorkspace.isVisible().catch(() => false))) break;
    await retryWorkspace.click().catch(() => undefined);
    await page.waitForTimeout(3_000);
  }

  // Sidebar <nav> can be "hidden" while Shell /me is still loading (empty disclosure).
  // Promotion smoke only needs a stable signed-in shell, not visible nav chrome.
  const shellReady = page
    .getByRole("button", { name: "Sign out", exact: true })
    .or(page.getByRole("link", { name: "Sign out" }))
    .or(page.getByRole("heading", { name: "Verify your email to continue", exact: true }))
    .or(page.getByRole("navigation").getByRole("link", { name: "Contacts", exact: true }))
    .or(page.getByRole("link", { name: "Super Admin", exact: true }))
    .or(page.getByRole("heading", { name: "Name your company", exact: true }))
    .or(page.getByText(/Activate your client workspace/i));

  const needsSetup = await page
    .getByRole("heading", { name: "Name your company", exact: true })
    .isVisible()
    .catch(() => false);
  const billingGate = await page
    .getByText(/Activate your client workspace/i)
    .isVisible()
    .catch(() => false);
  const superAdminHome = await page
    .getByRole("heading", { name: "Super Admin", exact: true })
    .isVisible()
    .catch(() => false);

  // Sign out mounts before Shell finishes /me; CRM nav links appear only after that.
  if (!needsSetup && !billingGate && !superAdminHome) {
    await expect(workspaceNavigation(page).getByRole("link", { name: "Contacts", exact: true })).toBeVisible({
      timeout: 90_000
    });
  }

  await expect(page.locator("body")).toContainText(
    /Sign out|Verify your email to continue|Name your company|Activate your client workspace|Billing is active|Super Admin|Overview/i,
    { timeout: 90_000 }
  );
  await expect(page.locator("body")).not.toContainText(
    /failed to load session|unauthorized|Workspace request timed out|Timed out loading workspace/i
  );
}

export const test = base.extend<{ signedInPage: Page }>({
  context: async ({ context }, use) => {
    await installProductionGuard(context);
    await use(context);
  },
  signedInPage: async ({ page }, use) => {
    const email = process.env.E2E_EMAIL;
    const password = process.env.E2E_PASSWORD;
    if (!email || !password) {
      throw new Error("E2E_EMAIL and E2E_PASSWORD are required for authenticated E2E tests.");
    }
    await page.goto("/sign-in", { waitUntil: "domcontentloaded" });
    await page.getByLabel(/email/i).fill(email);
    await page.getByRole("textbox", { name: /password/i }).fill(password);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await waitForAuthenticatedShell(page);
    await use(page);
  }
});

export { expect, waitForAuthenticatedShell };
