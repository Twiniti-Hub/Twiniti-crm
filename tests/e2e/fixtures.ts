import { test as base, expect, type Page } from "@playwright/test";
import { installProductionGuard } from "./productionGuard";

export function workspaceNavigation(page: Page) {
  return page.getByRole("navigation", { name: "Workspace navigation" });
}

/** Sidebar sign-out control in the signed-in CRM shell (not Verify Email or logout screens). */
export function shellSignOutButton(page: Page) {
  return page.locator("main.shell").getByRole("button", { name: "Sign out", exact: true });
}

async function expectSignedInReady(page: Page) {
  await expect(page.getByRole("heading", { name: /Verify your email to continue/i })).not.toBeVisible({
    timeout: 90_000
  });
  await expect(async () => {
    const onboarding = await page.getByRole("heading", { name: "Name your company", exact: true }).isVisible();
    const billing = await page.getByText(/Activate your client workspace/i).isVisible();
    const superAdmin = await page.getByRole("heading", { name: "Super Admin", exact: true }).isVisible();
    const crmNavReady = await workspaceNavigation(page).getByRole("link", { name: "Contacts", exact: true }).isVisible();
    expect(onboarding || billing || superAdmin || crmNavReady).toBe(true);
  }).toPass({ timeout: 90_000 });
}

async function waitForAuthenticatedShell(page: Page) {
  await expect(page).not.toHaveURL(/\/sign-in(?:[/?#]|$)/, { timeout: 60_000 });

  const analyticsAllow = page.getByRole("button", { name: /Allow analytics|Decline/i });
  if (await analyticsAllow.first().isVisible().catch(() => false)) {
    await analyticsAllow.filter({ hasText: /Decline/i }).click().catch(() => undefined);
  }

  const marketingNav = page.getByRole("navigation", { name: "Primary navigation" });
  await expect(marketingNav).not.toBeVisible({ timeout: 15_000 });

  await expectSignedInReady(page);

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
    /Sign out|Name your company|Activate your client workspace|Billing is active|Super Admin|Overview/i,
    { timeout: 90_000 }
  );
  await expect(page.locator("body")).not.toContainText(
    /failed to load session|unauthorized|Timed out loading workspace|Workspace request timed out/i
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
    await page.waitForURL((url) => !/\/sign-in(?:\/|$)/.test(url.pathname), { timeout: 60_000 });
    await waitForAuthenticatedShell(page);
    await use(page);
  }
});

export { expect, expectSignedInReady, waitForAuthenticatedShell };
