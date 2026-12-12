import { randomBytes } from "node:crypto";
import Stripe from "stripe";
import type { Page } from "@playwright/test";
import { test, expect, waitForAuthenticatedShell } from "./fixtures";
import { assertDevelopmentE2eBaseUrl } from "./productionGuard";
import { assertDevSignupHostname, devSignUpUrl } from "./devSignupHost";
import { assertPageUsesDevelopmentHexclaveProject, observeHexclaveProjectIds } from "./devHexclaveProject";

test.describe.configure({ retries: 0 });

const DEV_AUTO_TRIAL_CONFIG_MESSAGE =
  "Set LICENSE_DEV_AUTO_TRIAL=false on Render service twiniti-crm-dev-api-us (Development US API). "
  + "Current value must be false so /api/v1/billing exposes a real Stripe subscription for trial expiry.";

type BillingPayload = {
  status?: string;
  subscriptionId?: string | null;
  customerId?: string | null;
  trialEnd?: string | null;
  checkoutAllowed?: boolean;
};

function requireStripeTestKey(): string {
  const stripeKey = process.env.E2E_STRIPE_SECRET_KEY;
  if (!stripeKey) {
    throw new Error("E2E_STRIPE_SECRET_KEY must be set when the trial-expiry Playwright job runs.");
  }
  if (!stripeKey.startsWith("sk_test_")) {
    throw new Error("E2E_STRIPE_SECRET_KEY must be a Stripe test-mode secret (sk_test_…).");
  }
  return stripeKey;
}

function regionalApiOrigin(baseUrl: string) {
  const url = new URL(baseUrl);
  if (url.hostname === "loop-dev.twiniti.ai") {
    return process.env.E2E_REGIONAL_API_URL ?? "https://twiniti-crm-dev-us.onrender.com";
  }
  return baseUrl.replace(/\/$/, "");
}

async function fetchBilling(page: Page, apiOrigin: string): Promise<BillingPayload> {
  const billingResponse = await page.request.get(`${apiOrigin}/api/v1/billing`, {
    failOnStatusCode: false
  });
  if (billingResponse.status() === 401 || billingResponse.status() === 402) {
    throw new Error(
      `Billing API returned ${billingResponse.status()} — complete signup and start a Stripe trial before expiring it.`
    );
  }
  expect(billingResponse.ok()).toBeTruthy();
  const billingPayload = await billingResponse.json() as { data?: BillingPayload };
  return billingPayload.data ?? {};
}

async function assertRealStripeTrial(stripeKey: string, billing: BillingPayload) {
  if (billing.status === "trialing" && !billing.subscriptionId) {
    throw new Error(DEV_AUTO_TRIAL_CONFIG_MESSAGE);
  }
  if (!billing.subscriptionId || !billing.customerId) {
    return null;
  }
  const stripe = new Stripe(stripeKey);
  const subscription = await stripe.subscriptions.retrieve(billing.subscriptionId);
  const customer = await stripe.customers.retrieve(subscription.customer as string);
  if (customer.deleted) throw new Error("Stripe customer was deleted.");
  return { stripe, subscription, customer };
}

async function assertNotBlockedByVerification(page: Page) {
  const verifyHeading = page.getByRole("heading", { name: /verify your email/i });
  if (await verifyHeading.isVisible().catch(() => false)) {
    throw new Error(
      "Email verification gate blocks unattended trial-expiry E2E after guarded signup. "
      + "Use a Hexclave Development project that auto-verifies the signup domain, or run manually after verification."
    );
  }
}

async function guardedSignup(page: Page, readProjectIds: ReturnType<typeof observeHexclaveProjectIds>) {
  const runId = `${Date.now()}-${randomBytes(4).toString("hex")}`;
  const emailDomain = process.env.E2E_SIGNUP_EMAIL_DOMAIN ?? "example.test";
  const email = `e2e-trial-${runId}@${emailDomain}`;
  const password = `Twiniti-E2E-${runId}!`;

  await page.goto(devSignUpUrl(), { waitUntil: "domcontentloaded" });
  assertDevSignupHostname(new URL(page.url()).hostname);
  await assertPageUsesDevelopmentHexclaveProject(page, readProjectIds);

  await page.getByLabel("Company name", { exact: true }).fill(`E2E Trial ${runId}`);
  await page.locator("select").first().selectOption({ label: "United States" });
  await page.getByLabel("Work email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: /Create account/i }).click();
  await waitForAuthenticatedShell(page);
  await assertNotBlockedByVerification(page);
  return { email, password };
}

async function completeCheckoutForTrial(page: Page) {
  await page.goto(new URL("/billing", devSignUpUrl()).toString(), { waitUntil: "domcontentloaded" });
  const checkoutButton = page.getByRole("button", { name: /Continue to secure checkout/i });
  await expect(checkoutButton).toBeVisible({ timeout: 60_000 });
  await checkoutButton.click();

  await page.waitForURL(/checkout\.stripe\.com|\/billing\?success=1/, { timeout: 120_000 });
  if (/checkout\.stripe\.com/.test(page.url())) {
    const cardField = page.locator('input[name="cardNumber"], input[autocomplete="cc-number"]');
    if (await cardField.first().isVisible().catch(() => false)) {
      await cardField.first().fill("4242424242424242");
      await page.locator('input[name="cardExpiry"], input[autocomplete="cc-exp"]').first().fill("12/34").catch(() => undefined);
      await page.locator('input[name="cardCvc"], input[autocomplete="cc-csc"]').first().fill("123").catch(() => undefined);
    }
    const pay = page.getByRole("button", { name: /pay|subscribe|start trial/i });
    await pay.first().click({ timeout: 60_000 });
    await page.waitForURL(/\/billing\?success=1/, { timeout: 180_000 });
  }
}

async function ensureTrialingStripeSubscription(page: Page, apiOrigin: string, stripeKey: string) {
  let billing = await fetchBilling(page, apiOrigin);
  let linked = await assertRealStripeTrial(stripeKey, billing);
  if (linked) return linked;

  if (billing.checkoutAllowed === false && !billing.subscriptionId) {
    throw new Error(DEV_AUTO_TRIAL_CONFIG_MESSAGE);
  }

  await completeCheckoutForTrial(page);

  await expect.poll(async () => {
    billing = await fetchBilling(page, apiOrigin);
    return Boolean(billing.subscriptionId && (billing.status === "trialing" || billing.status === "active"));
  }, { timeout: 180_000, intervals: [3000, 5000, 10000] }).toBe(true);

  linked = await assertRealStripeTrial(stripeKey, billing);
  if (!linked) {
    throw new Error("Expected a Stripe-backed trialing workspace after checkout.");
  }
  return linked;
}

test("Development trial expiry locks the workspace, redirects to billing, and unlocks after payment", async ({ page }) => {
  const baseUrl = process.env.E2E_BASE_URL;
  const stripeKey = requireStripeTestKey();
  assertDevelopmentE2eBaseUrl(baseUrl);

  const readProjectIds = observeHexclaveProjectIds(page);
  await guardedSignup(page, readProjectIds);

  const apiOrigin = regionalApiOrigin(baseUrl!);
  const { stripe, subscription, customer } = await ensureTrialingStripeSubscription(page, apiOrigin, stripeKey);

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

  const restartButton = page.getByRole("button", { name: /Continue to secure checkout|Restart subscription/i });
  if (await restartButton.isVisible().catch(() => false)) {
    await restartButton.click();
    await page.waitForURL(/checkout\.stripe\.com|\/billing\?success=1/, { timeout: 120_000 });
    if (/checkout\.stripe\.com/.test(page.url())) {
      const cardField = page.locator('input[name="cardNumber"], input[autocomplete="cc-number"]');
      if (await cardField.first().isVisible().catch(() => false)) {
        await cardField.first().fill("4242424242424242");
        await page.locator('input[name="cardExpiry"], input[autocomplete="cc-exp"]').first().fill("12/34").catch(() => undefined);
        await page.locator('input[name="cardCvc"], input[autocomplete="cc-csc"]').first().fill("123").catch(() => undefined);
      }
      await page.getByRole("button", { name: /pay|subscribe/i }).first().click({ timeout: 60_000 });
      await page.waitForURL(/\/billing\?success=1/, { timeout: 180_000 });
    }
  }

  await expect.poll(async () => {
    const me = await page.request.get(`${apiOrigin}/api/v1/me`, { failOnStatusCode: false });
    if (!me.ok()) return "";
    const body = await me.json() as { data?: { billingStatus?: string } };
    return body.data?.billingStatus ?? "";
  }, { timeout: 180_000, intervals: [3000, 5000, 10000] }).toMatch(/active|trialing/);
});