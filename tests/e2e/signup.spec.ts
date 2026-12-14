import { randomBytes } from "node:crypto";
import { test, expect, waitForAuthenticatedShell } from "./fixtures";
import { waitForSignedInShellOrBillingGate } from "./waitSignedInOrBillingGate";
import { assertPageUsesDevelopmentHexclaveProject, observeHexclaveProjectIds } from "./devHexclaveProject";
import { assertDevSignupHostname, devSignUpUrl } from "./devSignupHost";
import { assertDevelopmentE2eBaseUrl } from "./productionGuard";

test.describe.configure({ retries: 0 });

test("Development sign-up creates a fresh guarded account on loop-dev", async ({ page }) => {
  assertDevelopmentE2eBaseUrl(process.env.E2E_BASE_URL);

  const readProjectIds = observeHexclaveProjectIds(page);
  const runId = `${Date.now()}-${randomBytes(4).toString("hex")}`;
  const emailDomain = process.env.E2E_SIGNUP_EMAIL_DOMAIN ?? "example.test";
  const email = `e2e-signup-${runId}@${emailDomain}`;
  const password = `Twiniti-E2E-${runId}!`;

  await page.goto(devSignUpUrl(), { waitUntil: "domcontentloaded" });
  assertDevSignupHostname(new URL(page.url()).hostname);
  await assertPageUsesDevelopmentHexclaveProject(page, readProjectIds);

  await expect(page.getByRole("heading", { name: "Start your Loop workspace" })).toBeVisible();
  await expect(page.getByRole("button", { name: /Create account/i })).toBeVisible();

  assertDevSignupHostname(new URL(page.url()).hostname);

  await page.getByLabel("Company name", { exact: true }).fill(`E2E Workspace ${runId}`);
  await page.locator("select").first().selectOption({ label: "United States" });
  await page.getByLabel("Work email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: /Create account/i }).click();

  console.log(`Development signup E2E created account @${emailDomain} (e2e-signup-* pattern)`);
  await waitForSignedInShellOrBillingGate(page);
});

test("Development fixed dev account sign-in", async ({ page }) => {
  const email = process.env.E2E_DEV_EMAIL;
  const password = process.env.E2E_DEV_PASSWORD;
  test.skip(
    !email || !password,
    "E2E_DEV_EMAIL and E2E_DEV_PASSWORD must be set for the fixed Development account sign-in."
  );

  assertDevelopmentE2eBaseUrl(process.env.E2E_BASE_URL);

  await page.goto(devSignUpUrl(), { waitUntil: "domcontentloaded" });
  assertDevSignupHostname(new URL(page.url()).hostname);

  await expect(page.getByRole("heading", { name: "Start your Loop workspace" })).toBeVisible();
  await expect(page.getByRole("button", { name: /Create account/i })).toBeVisible();

  const signInUrl = new URL("/sign-in", devSignUpUrl()).toString();
  await page.goto(signInUrl, { waitUntil: "domcontentloaded" });
  assertDevSignupHostname(new URL(page.url()).hostname);

  await page.getByLabel(/email/i).fill(email);
  await page.getByRole("textbox", { name: /password/i }).fill(password!);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await waitForAuthenticatedShell(page);
});