import Stripe from "stripe";
import type { AppEnv } from "@twiniti/config";
import {
  ensureOrganizationBilling,
  findOrganizationBillingByStripeId,
  getOrganizationBilling,
  updateOrganizationBilling,
  type Db
} from "@twiniti/db";
import { buildSubscriptionState, type TrialKind } from "@twiniti/license-api";
import { enqueueLicenseSubscriptionSync } from "./license-jobs.js";

export function configuredStripe(env: AppEnv) {
  if (!env.STRIPE_SECRET_KEY || !env.STRIPE_PRICE_ID) return null;
  return new Stripe(env.STRIPE_SECRET_KEY);
}

export function stripeObjectId(value: unknown): string | null {
  if (typeof value === "string") return value;
  if (value && typeof value === "object" && "id" in value && typeof value.id === "string") return value.id;
  return null;
}

function subscriptionStatus(status: string): string {
  if (status === "active") return "active";
  if (status === "trialing") return "trialing";
  if (status === "past_due" || status === "unpaid" || status === "incomplete" || status === "paused") return "past_due";
  if (status === "canceled" || status === "incomplete_expired") return "canceled";
  return "pending";
}

function subscriptionPeriodEnd(value: unknown): Date | null {
  return typeof value === "number" && Number.isFinite(value) ? new Date(value * 1000) : null;
}

function stripeDate(value: unknown): Date | null {
  return typeof value === "number" && Number.isFinite(value) ? new Date(value * 1000) : null;
}

/** Basil+ APIs moved current_period_end onto subscription items. */
export function subscriptionCurrentPeriodEnd(subscription: Record<string, unknown>): Date | null {
  const items = subscription.items && typeof subscription.items === "object"
    ? subscription.items as { data?: Array<{ current_period_end?: unknown }> }
    : {};
  return subscriptionPeriodEnd(items.data?.[0]?.current_period_end)
    ?? subscriptionPeriodEnd(subscription.current_period_end);
}

/** Basil invoice objects nest the subscription under parent.subscription_details. */
export function invoiceSubscriptionId(invoice: Record<string, unknown>): string | null {
  const legacy = stripeObjectId(invoice.subscription);
  if (legacy) return legacy;
  const parent = invoice.parent && typeof invoice.parent === "object"
    ? invoice.parent as Record<string, unknown>
    : null;
  if (!parent) return null;
  const details = parent.subscription_details && typeof parent.subscription_details === "object"
    ? parent.subscription_details as Record<string, unknown>
    : null;
  return stripeObjectId(details?.subscription) ?? stripeObjectId(parent.subscription);
}

function trialKind(trialStart: Date | null, trialEnd: Date | null, configuredDays: number): TrialKind {
  if (!trialStart || !trialEnd || trialEnd <= trialStart) return "none";
  const days = (trialEnd.getTime() - trialStart.getTime()) / (24 * 60 * 60 * 1000);
  if (days >= 80) return "three_month";
  if (days >= 5 && days <= 8 && configuredDays === 7) return "seven_day";
  return "unknown";
}

function stripeDiscountIds(value: unknown) {
  if (!Array.isArray(value)) return { promotionCodeId: null, couponId: null };
  const discount = value[0] && typeof value[0] === "object" ? value[0] as Record<string, unknown> : {};
  const promotionCode = stripeObjectId(discount.promotion_code);
  const coupon = stripeObjectId(discount.coupon);
  return { promotionCodeId: promotionCode, couponId: coupon };
}

export type ApplySubscriptionSyncResult = {
  organizationId: string;
  enteredTrialing: boolean;
  workspaceKind: string | null;
};

export function subscriptionEnteredTrialing(previousStatus: string, nextStatus: string) {
  return previousStatus !== "trialing" && nextStatus === "trialing";
}

export async function applySubscriptionEvent(db: Db, event: Stripe.Event, subscription: Record<string, unknown>): Promise<ApplySubscriptionSyncResult | null> {
  const subscriptionId = stripeObjectId(subscription.id);
  const customerId = stripeObjectId(subscription.customer);
  const metadata = subscription.metadata && typeof subscription.metadata === "object"
    ? subscription.metadata as Record<string, unknown>
    : {};
  let billing = await findOrganizationBillingByStripeId(db, { subscriptionId, customerId });
  const organizationId = typeof metadata.organizationId === "string" ? metadata.organizationId : billing?.organizationId;
  if (!billing && organizationId) {
    await ensureOrganizationBilling(db, organizationId);
    billing = await getOrganizationBilling(db, organizationId);
  }
  if (!billing) return null;

  const items = subscription.items && typeof subscription.items === "object"
    ? subscription.items as { data?: Array<{ price?: { id?: string } }> }
    : {};
  const priceId = items.data?.[0]?.price?.id ?? null;
  const trialStart = stripeDate(subscription.trial_start);
  const trialEnd = stripeDate(subscription.trial_end);
  const nextStatus = subscriptionStatus(String(subscription.status ?? "pending"));
  if (
    billing.lastStripeEventCreatedAt
    && billing.lastStripeEventCreatedAt.getTime() > event.created * 1000
    && !(billing.status === "pending" && ["active", "trialing"].includes(nextStatus))
  ) {
    return {
      organizationId: billing.organizationId,
      enteredTrialing: false,
      workspaceKind: typeof metadata.workspaceKind === "string" ? metadata.workspaceKind : null
    };
  }
  const discounts = stripeDiscountIds(subscription.discounts);
  const nextTrialKind = nextStatus === "trialing" ? trialKind(trialStart, trialEnd, 7) : "none";
  const convertedAt = billing.status === "trialing" && nextStatus === "active" ? new Date(event.created * 1000) : null;
  const periodEnd = subscriptionCurrentPeriodEnd(subscription);
  const previousStatus = billing.status;
  const workspaceKind = typeof metadata.workspaceKind === "string" ? metadata.workspaceKind : null;
  await updateOrganizationBilling(db, billing.organizationId, {
    status: nextStatus,
    stripeCustomerId: customerId,
    stripeSubscriptionId: subscriptionId,
    stripeSubscriptionStatus: String(subscription.status ?? "pending"),
    ...(priceId ? { stripePriceId: priceId } : {}),
    ...(trialStart ? { trialStart } : {}),
    ...(trialEnd ? { trialEnd } : {}),
    trialKind: nextTrialKind,
    ...(discounts.promotionCodeId ? { stripePromotionCodeId: discounts.promotionCodeId } : {}),
    ...(discounts.couponId ? { stripeCouponId: discounts.couponId } : {}),
    ...(periodEnd ? { currentPeriodEnd: periodEnd } : {}),
    cancelAtPeriodEnd: subscription.cancel_at_period_end === true,
    ...(convertedAt ? { trialConvertedAt: convertedAt } : {}),
    lastStripeEventCreatedAt: new Date(event.created * 1000)
  });
  return {
    organizationId: billing.organizationId,
    enteredTrialing: subscriptionEnteredTrialing(previousStatus, nextStatus),
    workspaceKind
  };
}

export async function resyncOrganizationBillingFromStripe(
  db: Db,
  env: AppEnv,
  organizationId: string
) {
  const stripe = configuredStripe(env);
  if (!stripe) {
    const error = new Error("Stripe billing is not configured") as Error & { statusCode: number };
    error.statusCode = 503;
    throw error;
  }
  const billing = await getOrganizationBilling(db, organizationId);
  if (!billing?.stripeSubscriptionId) {
    const error = new Error("No Stripe subscription is linked for this organization") as Error & { statusCode: number };
    error.statusCode = 409;
    throw error;
  }
  const subscription = await stripe.subscriptions.retrieve(billing.stripeSubscriptionId);
  const event = {
    id: `manual-resync:${organizationId}:${Date.now()}`,
    created: Math.floor(Date.now() / 1000),
    type: "customer.subscription.updated",
    data: { object: subscription }
  } as unknown as Stripe.Event;
  const sync = await applySubscriptionEvent(db, event, subscription as unknown as Record<string, unknown>);
  const syncedOrganizationId = sync?.organizationId ?? null;
  if (!syncedOrganizationId) {
    const error = new Error("Unable to apply Stripe subscription to organization billing") as Error & { statusCode: number };
    error.statusCode = 409;
    throw error;
  }
  const updated = await getOrganizationBilling(db, organizationId);
  if (updated) {
    await enqueueLicenseSubscriptionSync(db, env, buildSubscriptionState(updated, {
      eventId: event.id,
      eventCreatedAt: new Date(event.created * 1000),
      gracePeriodDays: env.LICENSE_API_GRACE_PERIOD_DAYS
    }));
  }
  return updated;
}