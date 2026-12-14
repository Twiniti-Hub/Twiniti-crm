import Stripe from "stripe";
import { randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { AppEnv } from "@twiniti/config";
import {
  ensureOrganizationBilling,
  findOrganizationBillingByStripeId,
  getOrganizationBilling,
  markStripeEventProcessed,
  recordStripeEvent,
  updateOrganizationBilling,
  type Db
} from "@twiniti/db";
import { audit, requireActor, requireOrgId, requireSuperAdmin, requireUserRole, sendError } from "../auth-hook.js";
import { buildSubscriptionState, enqueueLicenseSubscriptionSync } from "../license-jobs.js";
import {
  applySubscriptionEvent,
  configuredStripe,
  invoiceSubscriptionId,
  resyncOrganizationBillingFromStripe,
  stripeObjectId,
  type ApplySubscriptionSyncResult
} from "../billing-subscription-sync.js";

import { billingConfirmationError, mayReplaceSubscription, recoverCheckoutSubscription } from "../billing-recovery.js";
import { trackGa4FunnelEvent } from "../ga4-funnel.js";

type RawBodyRequest = FastifyRequest & { rawBody?: string | Buffer };

/** New workspaces get one cardless seven-day trial at their selected plan price. */
export function checkoutTerms(
  env: Pick<AppEnv, "STRIPE_PRICE_ID" | "STRIPE_PERSONAL_PRICE_ID">,
  workspaceKind: "company" | "personal" | undefined,
  billing: { stripeSubscriptionId?: string | null; trialStart?: Date | null }
) {
  // Never silently charge the organization price when Personal is misconfigured.
  const priceId = workspaceKind === "personal" ? env.STRIPE_PERSONAL_PRICE_ID : env.STRIPE_PRICE_ID;
  const trialDays = billing.stripeSubscriptionId || billing.trialStart ? 0 : 7;
  return {
    priceId,
    trialDays,
    sessionPolicy: `cardless-v1:${priceId}:${trialDays}`,
    payment_method_collection: trialDays ? "if_required" as const : "always" as const,
    subscription_data: trialDays ? {
      trial_period_days: trialDays,
      trial_settings: { end_behavior: { missing_payment_method: "cancel" as const } }
    } : {}
  };
}

export async function createOrganizationCheckoutSession(
  db: Db,
  env: AppEnv,
  input: {
    organizationId: string;
    customerEmail?: string | null;
    workspaceKind?: "company" | "personal";
    orgMemberDiscount?: boolean;
  }
) {
  const stripe = configuredStripe(env);
  if (!stripe) {
    const error = new Error("Stripe billing is not configured") as Error & { statusCode: number };
    error.statusCode = 503;
    throw error;
  }

  let billing = await ensureOrganizationBilling(db, input.organizationId);
  if (["active", "trialing"].includes(billing.status)) return null;

  const recovered = await reconcileCheckoutBilling(db, env, stripe, billing);
  billing = recovered.billing;
  if (["active", "trialing"].includes(billing.status)) return null;
  if (recovered.subscription && !mayReplaceSubscription(recovered.subscription)) {
    throw billingConfirmationError("An existing subscription needs attention. Manage billing instead of starting another checkout.");
  }

  const terms = checkoutTerms(env, input.workspaceKind, billing);
  const { priceId } = terms;
  if (!priceId) {
    const error = new Error("Stripe price is not configured") as Error & { statusCode: number };
    error.statusCode = 503;
    throw error;
  }

  // Reuse only a still-open session. Stripe idempotency keys are durable, so
  // a fixed organization key can otherwise return an expired checkout forever.
  if (billing.stripeCheckoutSessionId) {
    try {
      const existing = await stripe.checkout.sessions.retrieve(billing.stripeCheckoutSessionId);
      if (existing.status === "open" && existing.url) {
        if (existing.metadata?.checkoutPolicy === terms.sessionPolicy) return existing;
        // Retire pre-change sessions that require a card or use the wrong price.
        await stripe.checkout.sessions.expire(existing.id);
      }
    } catch (error) {
      // Do not create competing sessions after a network or expiration failure.
      if (!(error instanceof Stripe.errors.StripeInvalidRequestError) || error.code !== "resource_missing") throw error;
    }
  }

  const isPersonal = input.workspaceKind === "personal";
  const session = await stripe.checkout.sessions.create({
    mode: "subscription",
    payment_method_collection: terms.payment_method_collection,
    line_items: [{ price: priceId, quantity: 1 }],
    customer: billing.stripeCustomerId ?? undefined,
    customer_email: billing.stripeCustomerId ? undefined : input.customerEmail ?? undefined,
    client_reference_id: input.organizationId,
    allow_promotion_codes: !isPersonal,
    metadata: {
      organizationId: input.organizationId,
      regionCode: env.REGION_CODE,
      workspaceKind: input.workspaceKind ?? "company",
      checkoutPolicy: terms.sessionPolicy
    },
    subscription_data: {
      metadata: {
        organizationId: input.organizationId,
        regionCode: env.REGION_CODE,
        workspaceKind: input.workspaceKind ?? "company"
      },
      ...terms.subscription_data
    },
    success_url: `${env.WEB_ORIGIN.replace(/\/$/, "")}/billing?success=1`,
    cancel_url: `${env.WEB_ORIGIN.replace(/\/$/, "")}/billing?canceled=1`
  }, { idempotencyKey: `organization-checkout:${input.organizationId}:${randomUUID()}` });

  await updateOrganizationBilling(db, input.organizationId, {
    status: ["active", "trialing"].includes(billing.status) ? billing.status : "pending",
    stripeCheckoutSessionId: session.id,
    stripeCustomerId: stripeObjectId(session.customer),
    stripePriceId: priceId
  });
  void trackGa4FunnelEvent(env, undefined, {
    name: "begin_checkout",
    clientId: input.organizationId,
    params: {
      workspace_kind: input.workspaceKind ?? "company",
      currency: "USD"
    }
  });
  return session;
}

/** Repair local billing from Stripe; webhook delivery remains the primary sync path. */
async function reconcileCheckoutBilling(
  db: Db, env: AppEnv, stripe: Stripe,
  billing: NonNullable<Awaited<ReturnType<typeof getOrganizationBilling>>>
) {
  const subscription = await recoverCheckoutSubscription(billing, {
    session: (id) => stripe.checkout.sessions.retrieve(id),
    subscription: (id) => stripe.subscriptions.retrieve(id)
  });
  if (!subscription) return { billing, subscription };
  const event = {
    id: `checkout-recovery:${subscription.id}:${Date.now()}`,
    created: Math.floor(Date.now() / 1000),
    type: "customer.subscription.updated",
    data: { object: subscription }
  } as unknown as Stripe.Event;
  await applySubscriptionEvent(db, event, subscription as unknown as Record<string, unknown>);
  const updated = await getOrganizationBilling(db, billing.organizationId);
  if (!updated) throw billingConfirmationError();
  if (billing.stripeSubscriptionStatus !== subscription.status || billing.stripeSubscriptionId !== subscription.id) {
    await enqueueLicenseSubscriptionSync(db, env, buildSubscriptionState(updated, {
      eventId: event.id, eventCreatedAt: new Date(event.created * 1000),
      gracePeriodDays: env.LICENSE_API_GRACE_PERIOD_DAYS
    }));
  }
  return { billing: updated, subscription };
}

function stripeDiscountIds(value: unknown) {
  if (!Array.isArray(value)) return { promotionCodeId: null, couponId: null };
  const discount = value[0] && typeof value[0] === "object" ? value[0] as Record<string, unknown> : {};
  const promotionCode = stripeObjectId(discount.promotion_code);
  const coupon = stripeObjectId(discount.coupon);
  return { promotionCodeId: promotionCode, couponId: coupon };
}

async function applyCheckoutCompleted(db: Db, event: Stripe.Event, session: Record<string, unknown>) {
  const metadata = session.metadata && typeof session.metadata === "object"
    ? session.metadata as Record<string, unknown>
    : {};
  const organizationId = typeof metadata.organizationId === "string"
    ? metadata.organizationId
    : typeof session.client_reference_id === "string" ? session.client_reference_id : null;
  if (!organizationId) return null;
  const billing = await ensureOrganizationBilling(db, organizationId);
  if (billing.lastStripeEventCreatedAt && billing.lastStripeEventCreatedAt.getTime() > event.created * 1000) return organizationId;
  const discounts = stripeDiscountIds(session.discounts);
  await updateOrganizationBilling(db, organizationId, {
    // Stripe can deliver invoice/subscription activation before the checkout
    // completion event. Never downgrade an already active or trialing license.
    status: ["active", "trialing"].includes(billing.status) ? billing.status : "pending",
    stripeCustomerId: stripeObjectId(session.customer),
    stripeSubscriptionId: stripeObjectId(session.subscription),
    stripeCheckoutSessionId: stripeObjectId(session.id),
    ...(discounts.promotionCodeId ? { stripePromotionCodeId: discounts.promotionCodeId } : {}),
    ...(discounts.couponId ? { stripeCouponId: discounts.couponId } : {}),
    lastStripeEventCreatedAt: new Date(event.created * 1000)
  });
  return organizationId;
}

async function applyInvoiceSubscriptionEvent(
  db: Db,
  stripe: Stripe,
  event: Stripe.Event,
  invoice: Record<string, unknown>
) {
  const subscriptionId = invoiceSubscriptionId(invoice);
  if (!subscriptionId) return null;
  const subscription = await stripe.subscriptions.retrieve(subscriptionId);
  return applySubscriptionEvent(db, event, subscription as unknown as Record<string, unknown>);
}

export {
  applySubscriptionEvent,
  invoiceSubscriptionId,
  resyncOrganizationBillingFromStripe,
  stripeObjectId,
  subscriptionCurrentPeriodEnd,
  subscriptionEnteredTrialing,
  type ApplySubscriptionSyncResult
} from "../billing-subscription-sync.js";

export async function registerBillingRoutes(app: FastifyInstance, db: Db, env: AppEnv) {
  app.get("/api/v1/billing", async (request, reply) => {
    try {
      const actor = requireActor(request);
      const organizationId = requireOrgId(actor);
      let billing = await getOrganizationBilling(db, organizationId);
      let checkoutAllowed = !billing?.stripeSubscriptionId;
      if (billing && !["active", "trialing"].includes(billing.status)
        && (billing.stripeCheckoutSessionId || billing.stripeSubscriptionId)) {
        const stripe = configuredStripe(env);
        if (!stripe) throw billingConfirmationError();
        const recovered = await reconcileCheckoutBilling(db, env, stripe, billing);
        billing = recovered.billing;
        checkoutAllowed = !recovered.subscription || mayReplaceSubscription(recovered.subscription);
      }
      checkoutAllowed = checkoutAllowed && !["active", "trialing"].includes(billing?.status ?? "pending");
      return {
        data: {
          organizationId,
          checkoutAllowed,
          status: billing?.status ?? "pending",
          customerId: billing?.stripeCustomerId ?? null,
          subscriptionId: billing?.stripeSubscriptionId ?? null,
          stripeSubscriptionStatus: billing?.stripeSubscriptionStatus ?? null,
          currentPeriodEnd: billing?.currentPeriodEnd?.toISOString() ?? null,
          trialKind: billing?.trialKind ?? "none",
          trialStart: billing?.trialStart?.toISOString() ?? null,
          trialEnd: billing?.trialEnd?.toISOString() ?? null,
          stripePromotionCodeId: billing?.stripePromotionCodeId ?? null,
          stripeCouponId: billing?.stripeCouponId ?? null,
          trialConvertedAt: billing?.trialConvertedAt?.toISOString() ?? null,
          cancelAtPeriodEnd: billing?.cancelAtPeriodEnd ?? false,
          licenseProvisioningStatus: billing?.licenseProvisioningStatus ?? "pending",
          licenseDecision: billing?.licenseDecision ?? null,
          licenseStatus: billing?.licenseStatus ?? null,
          licenseReasonCode: billing?.licenseReasonCode ?? null,
          licenseGraceCutoff: billing?.licenseGraceCutoff?.toISOString() ?? null
        }
      };
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.post("/api/v1/billing/checkout-session", async (request, reply) => {
    try {
      const actor = requireActor(request);
      requireUserRole(actor, "admin");
      const organizationId = requireOrgId(actor);
      const workspaceKind = actor.workspaceKind === "personal" ? "personal" : "company";
      const orgMemberDiscount = workspaceKind === "personal"
        && Boolean(actor.hexclaveSubject)
        && (actor.workspaces ?? []).some((workspace) => workspace.workspaceKind === "company");
      const session = await createOrganizationCheckoutSession(db, env, {
        organizationId,
        customerEmail: actor.email,
        workspaceKind,
        orgMemberDiscount
      });
      if (!session) return { data: { status: (await getOrganizationBilling(db, organizationId))?.status ?? "pending", checkoutUrl: null } };
      await audit(db, actor, "billing.checkout_session.create", "organization", organizationId, { sessionId: session.id });
      return { data: { status: "pending", checkoutUrl: session.url, sessionId: session.id } };
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.post("/api/v1/billing/portal", async (request, reply) => {
    try {
      const actor = requireActor(request);
      requireUserRole(actor, "admin");
      const stripe = configuredStripe(env);
      const billing = await getOrganizationBilling(db, requireOrgId(actor));
      if (!stripe || !billing?.stripeCustomerId) {
        return reply.code(409).send({ error: { code: "billing_unavailable", message: "No Stripe customer is active for this organization" } });
      }
      const portal = await stripe.billingPortal.sessions.create({
        customer: billing.stripeCustomerId,
        return_url: `${env.WEB_ORIGIN.replace(/\/$/, "")}/settings`,
        configuration: env.STRIPE_BILLING_PORTAL_CONFIGURATION_ID || undefined
      });
      return { data: { url: portal.url } };
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.post("/api/v1/super-admin/organizations/:organizationId/billing/resync", async (request, reply) => {
    try {
      const actor = requireActor(request);
      requireSuperAdmin(actor);
      const organizationId = (request.params as { organizationId: string }).organizationId;
      const billing = await resyncOrganizationBillingFromStripe(db, env, organizationId);
      await audit(db, actor, "billing.stripe.resync", "organization", organizationId, {
        subscriptionId: billing?.stripeSubscriptionId ?? null,
        status: billing?.status ?? null,
        trialEnd: billing?.trialEnd?.toISOString() ?? null
      });
      return {
        data: {
          organizationId,
          status: billing?.status ?? "pending",
          stripeSubscriptionStatus: billing?.stripeSubscriptionStatus ?? null,
          trialKind: billing?.trialKind ?? "none",
          trialStart: billing?.trialStart?.toISOString() ?? null,
          trialEnd: billing?.trialEnd?.toISOString() ?? null,
          currentPeriodEnd: billing?.currentPeriodEnd?.toISOString() ?? null
        }
      };
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.post("/api/v1/webhooks/stripe", { config: { rawBody: true } }, async (request, reply) => {
    if (!env.STRIPE_WEBHOOK_SECRET) return reply.code(503).send({ error: "Stripe webhook is not configured" });
    const stripe = configuredStripe(env);
    if (!stripe) return reply.code(503).send({ error: "Stripe is not configured" });
    const signature = request.headers["stripe-signature"];
    const rawBody = (request as RawBodyRequest).rawBody;
    if (!signature || !rawBody) return reply.code(400).send({ error: "Missing Stripe webhook signature or body" });

    let event: Stripe.Event;
    try {
      event = stripe.webhooks.constructEvent(rawBody, signature, env.STRIPE_WEBHOOK_SECRET);
    } catch (error) {
      return reply.code(400).send({ error: error instanceof Error ? error.message : "Invalid Stripe signature" });
    }

    const object = event.data.object as unknown as Record<string, unknown>;
    const metadata = object.metadata && typeof object.metadata === "object" ? object.metadata as Record<string, unknown> : {};
    const organizationId = typeof metadata.organizationId === "string" ? metadata.organizationId : null;
    const firstDelivery = await recordStripeEvent(db, {
      stripeEventId: event.id,
      eventType: event.type,
      organizationId,
      payload: object
    });
    if (!firstDelivery) return { received: true, duplicate: true };

    let syncOrganizationId: string | null = organizationId;
    let trialSync: ApplySubscriptionSyncResult | null = null;
    switch (event.type) {
      case "checkout.session.completed":
        syncOrganizationId = await applyCheckoutCompleted(db, event, object);
        break;
      case "customer.subscription.created":
      case "customer.subscription.updated":
        trialSync = await applySubscriptionEvent(db, event, object);
        syncOrganizationId = trialSync?.organizationId ?? null;
        break;
      case "customer.subscription.deleted": {
        const deleted = await applySubscriptionEvent(db, event, object);
        syncOrganizationId = deleted?.organizationId ?? null;
        break;
      }
      case "invoice.paid":
      case "invoice.payment_failed":
        trialSync = await applyInvoiceSubscriptionEvent(db, stripe, event, object);
        syncOrganizationId = trialSync?.organizationId ?? null;
        break;
      default:
        break;
    }
    if (trialSync?.enteredTrialing) {
      void trackGa4FunnelEvent(env, request.log, {
        name: "trial_started",
        clientId: trialSync.organizationId,
        params: { workspace_kind: trialSync.workspaceKind ?? "company" }
      });
    }
    if (syncOrganizationId) {
      const billing = await getOrganizationBilling(db, syncOrganizationId);
      if (billing) {
        await enqueueLicenseSubscriptionSync(db, env, buildSubscriptionState(billing, {
          eventId: event.id,
          eventCreatedAt: new Date(event.created * 1000),
          gracePeriodDays: env.LICENSE_API_GRACE_PERIOD_DAYS
        }));
      }
    }
    await markStripeEventProcessed(db, event.id);
    return { received: true };
  });
}
