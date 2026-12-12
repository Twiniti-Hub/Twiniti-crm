import { randomBytes } from "node:crypto";
import Stripe from "stripe";
import { test, expect, waitForAuthenticatedShell } from "./fixtures";
import { assertDevelopmentE2eBaseUrl } from "./productionGuard";
import { assertDevSignupHostname, devSignUpUrl } from "./devSignupHost";
import { assertPageUsesDevelopmentHexclaveProject, observeHexclaveProjectIds } from "./devHexclaveProject";

test.describe.configure({ retries: 0 });

const DEV_AUTO_TRIAL_CONFIG_MESSAGE =
  "Set LICENSE_DEV_AUTO_TRIAL=false on Render service twiniti-crm-dev-api-us (Development US API). "
  + "Current value must be false so /api/v1/billing exposes a real Stripe subscription for trial expiry.";

function regionalApiOrigin(baseUrl: string) {
  const url = new URL(baseUrl);
  if (url.hostname === "loop-dev.twiniti.ai") {
    return process.env.E2E_REGIONAL_API_URL ?? "https://twiniti-crm-dev-us.onrender.com";
  }
  return baseUrl.replace(/\/$/, "");
}

async function assertRealStripeTrial(
  stripeKey: string,
  billing: { status?: string; subscriptionId?: string | null; customerId?: string | null; trialEnd?: string | null }
) {
  if (billing.status === "trialing" && !billing.subscriptionId) {
    throw new Error(DEV_AUTO_TRIAL_CONFIG_MESSAGE);
  }
  if (!billing.subscriptionId || !billing.customerId) {
    throw new Error("Expected a Stripe-backed trialing workspace before expiring the trial.");
  }
  const stripe = new Stripe(stripeKey);
  const subscription = await stripe.subscriptions.retrieve(billing.subscriptionId);
  const customer = await stripe.customers.retrieve(subscription.customer as string);
  if (customer.deleted) throw new Error("Stripe customer was deleted.");
  return { stripe, subscription, customer };
}

test("Development trial expiry locks the workspace, redirects to billing, and unlocks after payment", async ({ page }) => {
  const baseUrl = process.env.E2E_BASE_URL;
  const stripeKey = process.env.E2E_STRIPE_SECRET_KEY;
  assertDevelopmentE2eBaseUrl(baseUrl);
  if (!stripeKey) {
    throw new Error("E2E_STRIPE_SECRET_KEY is required for the trial-expiry Playwright spec.");
  }

  const readProjectIds = observeHexclaveProjectIds(page);
  const runId = `${Date.now()}-${randomBytes(4).toString("hex")}`;
  const email = process.env.E2E_TRIAL_EXPIRY_EMAIL ?? `e2e-trial-${runId}@${process.env.E2E_SIGNUP_EMAIL_DOMAIN ?? "example.test"}`;
  const password = process.env.E2E_TRIAL_EXPIRY_PASSWORD ?? `Twiniti-E2E-${runId}!`;

  if (process.env.E2E_TRIAL_EXPIRY_EMAIL) {
    await page.goto(new URL("/sign-in", devSignUpUrl()).toString(), { waitUntil: "domcontentloaded" });
    await page.getByLabel(/email/i).fill(email);
    await page.getByRole("textbox", { name: /password/i }).fill(password);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await waitForAuthenticatedShell(page);
  } else {
    await page.goto(devSignUpUrl(), { waitUntil: "domcontentloaded" });
    assertDevSignupHostname(new URL(page.url()).hostname);
    await assertPageUsesDevelopmentHexclaveProject(page, readProjectIds);
    await page.getByLabel("Company name", { exact: true }).fill(`E2E Trial ${runId}`);
    await page.locator("select").first().selectOption({ label: "United States" });
    await page.getByLabel("Work email", { exact: true }).fill(email);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: /Create account/i }).click();
    await waitForAuthenticatedShell(page);
  }

  const apiOrigin = regionalApiOrigin(baseUrl!);
  const billingResponse = await page.request.get(`${apiOrigin}/api/v1/billing`, {
    failOnStatusCode: false
  });
  if (billingResponse.status() === 402 || billingResponse.status() === 401) {
    throw new Error(
      "Trial-expiry E2E needs an authenticated workspace with an active Stripe trial. "
      + "Complete email verification and billing checkout in Development, or set E2E_TRIAL_EXPIRY_EMAIL / E2E_TRIAL_EXPIRY_PASSWORD."
    );
  }
  expect(billingResponse.ok()).toBeTruthy();
  const billingPayload = await billingResponse.json() as { data?: Record<string, unknown> };
  const billing = billingPayload.data ?? {};
  const { stripe, subscription, customer } = await assertRealStripeTrial(stripeKey, {
    status: String(billing.status ?? ""),
    subscriptionId: billing.subscriptionId as string | null,
    customerId: billing.customerId as string | null,
    trialEnd: billing.trialEnd as string | null
  });

  if (customer.test_clock) {
    const trialEnd = subscription.trial_end ?? Math.floor(Date.now() / 1000) + 3600;
    await stripe.testHelpers.testClocks.advance(customer.test_clock as string, {
      frozen_time: trialEnd + 120
    });
  } else {
    await stripe.subscriptions.update(subscription.id, { trial_end: "now" });
  }

  await expect.poll(async () => {
    const probe = await page.request.get(`${apiOrigin}/api/v1/contacts?limit=1`, { failOnStatusCode: false });
    return probe.status();
  }, { timeout: 120_000, intervals: [2000, 5000, 10000] }).toBe(402);

  await page.goto(new URL("/overview", devSignUpUrl()).toString(), { waitUntil: "domcontentloaded" });
  await expect(page).toHaveURL(/\/billing(?:[/?#]|$)/, { timeout: 30_000 });
  await expect(page.getByRole("heading", { name: /Activate your client workspace|subscription has expired/i })).toBeVisible();

  const checkoutButton = page.getByRole("button", { name: /Start checkout|Subscribe|Activate/i });
  if (await checkoutButton.isVisible().catch(() => false)) {
    await checkoutButton.click();
    const stripeFrame = page.frameLocator('iframe[name*="stripe"], iframe[src*="checkout"]').first();
    await stripeFrame.getByLabel(/card number/i).fill("4242424242424242", { timeout: 60_000 }).catch(() => undefined);
    await stripeFrame.getByLabel(/expiration/i).fill("12/34").catch(() => undefined);
    await stripeFrame.getByLabel(/cvc|security code/i).fill("123").catch(() => undefined);
    await stripeFrame.getByRole("button", { name: /pay|subscribe/i }).click().catch(() => undefined);
  }

  await expect.poll(async () => {
    const me = await page.request.get(`${apiOrigin}/api/v1/me`, { failOnStatusCode: false });
    if (!me.ok()) return "";
    const body = await me.json() as { data?: { billingStatus?: string } };
    return body.data?.billingStatus ?? "";
  }, { timeout: 180_000, intervals: [3000, 5000, 10000] }).toMatch(/active|trialing/);
});