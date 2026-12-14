import { randomBytes } from "node:crypto";
import Stripe from "stripe";
import { test, expect, waitForAuthenticatedShell } from "./fixtures";
import {
  assertDevelopmentE2eBaseUrl,
  assertDevelopmentE2eRegionalApiUrl
} from "./productionGuard";
import { assertDevSignupHostname, devSignUpUrl } from "./devSignupHost";
import { assertPageUsesDevelopmentHexclaveProject, observeHexclaveProjectIds } from "./devHexclaveProject";
import { waitForSignedInShellOrBillingGate } from "./waitSignedInOrBillingGate";

test.describe.configure({ retries: 0 });

const TRIAL_LENGTH_SECONDS = 90;
const EXPIRED_SUBSCRIPTION_HEADING = "Your subscription has expired";

function regionalApiOrigin(webBaseUrl: string): string {
  const apiUrl = process.env.E2E_REGIONAL_API_URL;
  if (apiUrl?.trim()) {
    return assertDevelopmentE2eRegionalApiUrl(apiUrl);
  }
  const url = new URL(webBaseUrl);
  if (url.hostname === "loop-dev.twiniti.ai") {
    return assertDevelopmentE2eRegionalApiUrl("https://twiniti-crm-dev-us.onrender.com");
  }
  return assertDevelopmentE2eRegionalApiUrl(webBaseUrl);
}

function requireStripePriceId(): string {
  const priceId = process.env.E2E_STRIPE_PRICE_ID?.trim();
  if (!priceId) {
    throw new Error("E2E_STRIPE_PRICE_ID is required for the trial-expiry Playwright spec.");
  }
  return priceId;
}

function createStripeE2eClient(secretKey: string): Stripe {
  const trimmed = secretKey.trim();
  if (!trimmed.startsWith("sk_test_") && !trimmed.startsWith("rk_test_")) {
    throw new Error("E2E_STRIPE_SECRET_KEY must be a test-mode secret (sk_test_ or rk_test_ prefix).");
  }
  return new Stripe(trimmed);
}

async function readOrganizationId(page: import("@playwright/test").Page, apiOrigin: string): Promise<string> {
  const meResponse = await page.request.get(`${apiOrigin}/api/v1/me`, { failOnStatusCode: false });
  expect(meResponse.ok()).toBeTruthy();
  const body = await meResponse.json() as { data?: { organizationId?: string | null } };
  const organizationId = body.data?.organizationId?.trim();
  if (!organizationId) {
    throw new Error("Expected /api/v1/me to return organizationId after signup.");
  }
  return organizationId;
}

async function provisionClockBackedTrial(
  stripe: Stripe,
  input: { runId: string; email: string; organizationId: string; priceId: string }
) {
  const frozenTime = Math.floor(Date.now() / 1000);
  const testClock = await stripe.testHelpers.testClocks.create({
    frozen_time: frozenTime,
    name: `e2e-trial-${input.runId}`
  });
  if (testClock.livemode) {
    throw new Error("Stripe test clock was created in live mode.");
  }
  const customer = await stripe.customers.create({
    email: input.email,
    test_clock: testClock.id,
    metadata: { organizationId: input.organizationId }
  });
  const retrievedCustomer = await stripe.customers.retrieve(customer.id);
  if (retrievedCustomer.deleted || retrievedCustomer.livemode) {
    throw new Error("E2E Stripe customer must be test mode (livemode === false).");
  }
  const trialEnd = frozenTime + TRIAL_LENGTH_SECONDS;
  const subscription = await stripe.subscriptions.create({
    customer: customer.id,
    items: [{ price: input.priceId }],
    trial_end: trialEnd,
    metadata: { organizationId: input.organizationId, workspaceKind: "company" }
  });
  return { testClock, customer, subscription, trialEnd };
}

async function waitForBillingSubscription(
  page: import("@playwright/test").Page,
  apiOrigin: string,
  subscriptionId: string
) {
  await expect.poll(async () => {
    const response = await page.request.get(`${apiOrigin}/api/v1/billing`, { failOnStatusCode: false });
    if (!response.ok()) return "";
    const payload = await response.json() as { data?: { subscriptionId?: string | null } };
    return payload.data?.subscriptionId ?? "";
  }, { timeout: 180_000, intervals: [2000, 5000, 10000] }).toBe(subscriptionId);
}

async function payCustomerWithTestCard(stripe: Stripe, customerId: string): Promise<string> {
  const paymentMethod = await stripe.paymentMethods.attach("pm_card_visa", { customer: customerId });
  await stripe.customers.update(customerId, {
    invoice_settings: { default_payment_method: paymentMethod.id }
  });

  const listOpen = async () => stripe.invoices.list({ customer: customerId, status: "open", limit: 10 });
  let open = await listOpen();
  if (open.data.length === 0) {
    const drafts = await stripe.invoices.list({ customer: customerId, status: "draft", limit: 10 });
    for (const draft of drafts.data) {
      const finalized = await stripe.invoices.finalizeInvoice(draft.id);
      if (finalized.status === "open") {
        open = await listOpen();
      }
    }
  }
  if (open.data.length === 0) {
    const subscriptions = await stripe.subscriptions.list({ customer: customerId, status: "all", limit: 1 });
    const subscriptionId = subscriptions.data[0]?.id;
    if (subscriptionId) {
      const created = await stripe.invoices.create({
        customer: customerId,
        subscription: subscriptionId,
        pending_invoice_items_behavior: "include"
      });
      const finalized = await stripe.invoices.finalizeInvoice(created.id);
      if (finalized.status !== "open" && finalized.status !== "paid") {
        throw new Error(`Expected finalized invoice to be open or paid, got ${finalized.status}.`);
      }
      open = await listOpen();
    }
  }

  if (open.data.length === 0) {
    throw new Error("No open Stripe invoice to pay for the trial-expiry E2E customer.");
  }

  let paidInvoiceId = "";
  for (const invoice of open.data) {
    const paid = await stripe.invoices.pay(invoice.id);
    if (paid.status !== "paid") {
      throw new Error(`Stripe invoice ${paid.id} payment ended in status ${paid.status}, expected paid.`);
    }
    paidInvoiceId = paid.id;
  }
  if (!paidInvoiceId) {
    throw new Error("Stripe invoice payment did not reach paid status.");
  }
  return paidInvoiceId;
}

test("Development trial expiry locks the workspace, redirects to billing, and unlocks after payment", async ({ page }) => {
  const baseUrl = process.env.E2E_BASE_URL;
  const stripeKey = process.env.E2E_STRIPE_SECRET_KEY;
  assertDevelopmentE2eBaseUrl(baseUrl);
  if (!stripeKey) {
    throw new Error("E2E_STRIPE_SECRET_KEY is required for the trial-expiry Playwright spec.");
  }
  const priceId = requireStripePriceId();
  const stripe = createStripeE2eClient(stripeKey);

  const readProjectIds = observeHexclaveProjectIds(page);
  const runId = `${Date.now()}-${randomBytes(4).toString("hex")}`;
  const dedicatedEmail = process.env.E2E_TRIAL_EXPIRY_EMAIL?.trim();
  const dedicatedPassword = process.env.E2E_TRIAL_EXPIRY_PASSWORD?.trim();
  const email = dedicatedEmail ?? `e2e-trial-${runId}@${process.env.E2E_SIGNUP_EMAIL_DOMAIN ?? "example.test"}`;
  const password = dedicatedPassword ?? `Twiniti-E2E-${runId}!`;

  if (dedicatedEmail) {
    await page.goto(new URL("/sign-in", devSignUpUrl()).toString(), { waitUntil: "domcontentloaded" });
    await assertPageUsesDevelopmentHexclaveProject(page, readProjectIds);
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
    await waitForSignedInShellOrBillingGate(page);
  }

  const apiOrigin = regionalApiOrigin(baseUrl!);
  const organizationId = await readOrganizationId(page, apiOrigin);
  const { testClock, customer, subscription } = await provisionClockBackedTrial(stripe, {
    runId,
    email,
    organizationId,
    priceId
  });

  await waitForBillingSubscription(page, apiOrigin, subscription.id);

  const nowSec = Math.floor(Date.now() / 1000);
  await stripe.subscriptions.update(subscription.id, { trial_end: nowSec - 10 });
  await stripe.testHelpers.testClocks.advance(testClock.id, { frozen_time: nowSec + 120 });

  // Trial end is forced to the past; 120s covers Dev webhook and worker resync lag without inflating every poll.
  await expect.poll(async () => {
    const probe = await page.request.get(`${apiOrigin}/api/v1/contacts?limit=1`, { failOnStatusCode: false });
    return probe.status();
  }, { timeout: 120_000, intervals: [3000, 5000, 10000] }).toBe(402);

  await page.goto(new URL("/overview", devSignUpUrl()).toString(), { waitUntil: "domcontentloaded" });
  await expect(page).toHaveURL(/\/billing(?:[/?#]|$)/, { timeout: 30_000 });
  await expect.poll(async () => {
    const heading = page.getByRole("heading", { name: EXPIRED_SUBSCRIPTION_HEADING, exact: true });
    if (await heading.isVisible()) {
      return "visible";
    }
    await page.reload({ waitUntil: "domcontentloaded" });
    return "";
  }, { timeout: 120_000, intervals: [3000, 5000, 10000] }).toBe("visible");

  const paidInvoiceId = await payCustomerWithTestCard(stripe, customer.id);
  expect(paidInvoiceId).toMatch(/^in_/);
  await stripe.testHelpers.testClocks.advance(testClock.id, { frozen_time: nowSec + 600 });

  await expect.poll(async () => {
    const me = await page.request.get(`${apiOrigin}/api/v1/me`, { failOnStatusCode: false });
    if (!me.ok()) return "";
    const body = await me.json() as { data?: { billingStatus?: string } };
    return body.data?.billingStatus ?? "";
  }, { timeout: 180_000, intervals: [3000, 5000, 10000] }).toBe("active");
});