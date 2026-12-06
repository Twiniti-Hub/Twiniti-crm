import { test, expect, waitForAuthenticatedShell } from "./fixtures";
import { assertDevSignupHostname, devSignUpUrl } from "./devSignupHost";

test.describe.configure({ retries: 0 });

test("Development sign-up page and fixed dev account sign-in", async ({ page }) => {
  const email = process.env.E2E_DEV_EMAIL;
  const password = process.env.E2E_DEV_PASSWORD;
  test.skip(
    !email || !password,
    "E2E_DEV_EMAIL and E2E_DEV_PASSWORD must be set for the Development signup smoke (no generated accounts)."
  );

  await page.goto(devSignUpUrl(), { waitUntil: "domcontentloaded" });
  assertDevSignupHostname(new URL(page.url()).hostname);

  await expect(page.getByRole("heading", { name: "Start your Loop workspace" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Create account", exact: true })).toBeVisible();

  const signInUrl = new URL("/sign-in", devSignUpUrl()).toString();
  await page.goto(signInUrl, { waitUntil: "domcontentloaded" });
  assertDevSignupHostname(new URL(page.url()).hostname);

  await page.getByLabel(/email/i).fill(email!);
  await page.getByRole("textbox", { name: /password/i }).fill(password!);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await waitForAuthenticatedShell(page);
});