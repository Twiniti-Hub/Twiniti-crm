import { test as base, expect, type Page } from "@playwright/test";
import { installProductionGuard } from "./productionGuard";

async function waitForAuthenticatedShell(page: Page) {
  await expect(page).not.toHaveURL(/\/sign-in(?:[/?#]|$)/, { timeout: 60_000 });

  const analyticsAllow = page.getByRole("button", { name: /Allow analytics|Decline/i });
  if (await analyticsAllow.first().isVisible().catch(() => false)) {
    await analyticsAllow.filter({ hasText: /Decline/i }).click().catch(() => undefined);
  }

  const marketingNav = page.getByRole("navigation", { name: "Primary navigation" });
  await expect(marketingNav).not.toBeVisible({ timeout: 15_000 });

  const crmNav = page.getByRole("navigation", { name: "Workspace navigation" });
  await expect(crmNav).toBeVisible({ timeout: 90_000 });

  await expect(page.locator("body")).toContainText(
    /Sign out|Name your company|Activate your client workspace|Billing is active|Super Admin/i,
    { timeout: 90_000 }
  );
  await expect(page.locator("body")).not.toContainText(/failed to load session|unauthorized/i);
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
