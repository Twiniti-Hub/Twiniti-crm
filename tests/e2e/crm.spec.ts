import { test, expect, workspaceNavigation } from "./fixtures";

/**
 * Promotion smoke: one sign-in, workspace sanity, then core CRM boards.
 * Keeps a single Playwright test so CI retries do not repeat Hexclave login.
 */
test("promotion smoke: sign-in, workspace, Contacts and Companies", async ({ signedInPage: page }) => {
  test.setTimeout(180_000);

  await expect(page).not.toHaveURL(/sign-in/);
  await expect(page.getByRole("navigation", { name: "Primary navigation" })).not.toBeVisible();
  await expect(
    page
      .getByRole("button", { name: "Sign out", exact: true })
      .or(page.getByRole("heading", { name: "Name your company", exact: true }))
      .or(page.getByText(/Activate your client workspace/i))
      .or(page.getByRole("link", { name: "Super Admin", exact: true }))
  ).toBeVisible();
  await expect(page.locator("body")).not.toContainText(/failed to load session|unauthorized|Timed out loading workspace/i);
  await expect(page.locator("body")).toContainText(/Onboarding|Billing|Overview|Super Admin|Sign out/i);

  const needsSetup = (await page.getByRole("heading", { name: "Name your company", exact: true }).count()) > 0;
  const billingGate = (await page.getByText(/Activate your client workspace/i).count()) > 0;
  const superAdminHome = (await page.getByRole("heading", { name: "Super Admin", exact: true }).count()) > 0;
  if (needsSetup || billingGate || superAdminHome) {
    return;
  }

  const nav = workspaceNavigation(page);
  await expect(nav.getByRole("link", { name: "Contacts", exact: true })).toBeVisible();

  await page.goto("/contacts", { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("heading", { name: "Contacts", exact: true })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole("link", { name: "Kanban", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "List", exact: true })).toBeVisible();

  await page.goto("/companies", { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("heading", { name: "Companies", exact: true })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole("link", { name: "Kanban", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "List", exact: true })).toBeVisible();
});