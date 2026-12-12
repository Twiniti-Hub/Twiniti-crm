import type { AuthActor } from "@twiniti/auth";

const UNLOCKED_BILLING_STATUSES = new Set(["active", "trialing"]);

export function isBillingExemptApiPath(url: string): boolean {
  return url === "/api/v1/me"
    || url.startsWith("/api/v1/billing")
    || url === "/api/v1/invitations/accept"
    || /^\/api\/v1\/invitations\/[^/]+$/.test(url);
}

export function shouldBlockWorkspaceForBilling(actor: AuthActor, url: string): boolean {
  return Boolean(
    actor.organizationId
    && !actor.isSuperAdmin
    && actor.billingStatus
    && !UNLOCKED_BILLING_STATUSES.has(actor.billingStatus)
    && !isBillingExemptApiPath(url)
  );
}