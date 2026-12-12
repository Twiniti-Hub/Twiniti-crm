import assert from "node:assert/strict";
import test from "node:test";
import type { AuthActor } from "@twiniti/auth";
import {
  ACTIVE_PERIOD_END_RESYNC_GRACE_MS,
  effectiveOrganizationBillingStatus,
  isWorkspaceEntitled
} from "@twiniti/license-api";
import { isBillingExemptApiPath, shouldBlockWorkspaceForBilling } from "../auth-billing-gate.js";

function actor(billingStatus: string): AuthActor {
  return {
    type: "user",
    id: "user-1",
    organizationId: "org-1",
    needsSetup: false,
    isSuperAdmin: false,
    billingStatus
  } as AuthActor;
}

function mcpAllowsBillingStatus(status: string | null): boolean {
  return Boolean(status && ["active", "trialing"].includes(status));
}

const periodEnd = Date.parse("2026-11-05T12:00:00Z");
const activeBilling = { status: "active", trialEnd: null, currentPeriodEnd: new Date(periodEnd) };

test("auth-hook 402 uses effective billing status from shared entitlement", () => {
  const inGrace = effectiveOrganizationBillingStatus(
    activeBilling,
    periodEnd + ACTIVE_PERIOD_END_RESYNC_GRACE_MS - 60_000
  );
  assert.equal(inGrace, "active");
  assert.equal(shouldBlockWorkspaceForBilling(actor(inGrace!), "/api/v1/contacts"), false);

  const locked = effectiveOrganizationBillingStatus(
    activeBilling,
    periodEnd + ACTIVE_PERIOD_END_RESYNC_GRACE_MS + 60_000
  );
  assert.equal(locked, "expired");
  assert.equal(shouldBlockWorkspaceForBilling(actor(locked!), "/api/v1/contacts"), true);
  assert.equal(isBillingExemptApiPath("/api/v1/billing"), true);
});

test("MCP OAuth billing gate honors effectiveOrganizationBillingStatus", () => {
  assert.equal(mcpAllowsBillingStatus(effectiveOrganizationBillingStatus(
    activeBilling,
    periodEnd + ACTIVE_PERIOD_END_RESYNC_GRACE_MS - 60_000
  )), true);
  assert.equal(mcpAllowsBillingStatus(effectiveOrganizationBillingStatus(
    activeBilling,
    periodEnd + ACTIVE_PERIOD_END_RESYNC_GRACE_MS + 60_000
  )), false);
  assert.equal(mcpAllowsBillingStatus(effectiveOrganizationBillingStatus(
    { status: "past_due", trialEnd: null, currentPeriodEnd: new Date(periodEnd) },
    periodEnd + 60_000
  )), false);
});

test("API-key agent billing status mapping uses isWorkspaceEntitled", () => {
  const entitled = isWorkspaceEntitled(activeBilling, periodEnd + ACTIVE_PERIOD_END_RESYNC_GRACE_MS - 60_000);
  const locked = isWorkspaceEntitled(activeBilling, periodEnd + ACTIVE_PERIOD_END_RESYNC_GRACE_MS + 60_000);
  assert.equal(entitled, true);
  assert.equal(locked, false);
  const stripeStatus = effectiveOrganizationBillingStatus(activeBilling, periodEnd + ACTIVE_PERIOD_END_RESYNC_GRACE_MS - 60_000);
  const agentBillingStatus = entitled ? stripeStatus : "expired";
  assert.equal(agentBillingStatus, "active");
  assert.equal(entitled ? stripeStatus : "expired", locked ? "expired" : stripeStatus);
});