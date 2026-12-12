import type { Me } from "./me";

const UNLOCKED_BILLING_STATUSES = new Set(["active", "trialing"]);

export function isBillingWorkspaceUnlocked(me: Me | null): boolean {
  if (!me?.billingStatus || me.isSuperAdmin) return true;
  return UNLOCKED_BILLING_STATUSES.has(me.billingStatus);
}

export function billingGateRedirectPath(me: Me | null, pathname: string): "/billing" | null {
  if (isBillingWorkspaceUnlocked(me)) return null;
  if (pathname.startsWith("/billing") || pathname.startsWith("/accept-invite")) return null;
  return "/billing";
}

/** Callback tokens must be consumed before any workspace or billing redirects. */
export function authFlowStage(pathname: string, me: Me | null) {
  if (pathname === "/handler" || pathname.startsWith("/handler/")) return "callback";
  if (me?.primaryEmailVerified === false) return "verification";
  if (me?.needsSetup) return "setup";
  return "workspace";
}
