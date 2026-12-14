import assert from "node:assert/strict";
import test from "node:test";
import type { AuthActor } from "@twiniti/auth";
import { isBillingExemptApiPath, shouldBlockWorkspaceForBilling } from "../auth-billing-gate.js";

function actor(overrides: Partial<AuthActor> = {}): AuthActor {
  return {
    type: "user",
    id: "user-1",
    organizationId: "org-1",
    needsSetup: false,
    isSuperAdmin: false,
    billingStatus: "active",
    ...overrides
  } as AuthActor;
}

test("auth billing gate returns 402 for locked billing states and 200 for trialing and active", () => {
  for (const status of ["pending", "canceled", "past_due", "expired"]) {
    assert.equal(shouldBlockWorkspaceForBilling(actor({ billingStatus: status }), "/api/v1/contacts"), true);
  }
  for (const status of ["trialing", "active"]) {
    assert.equal(shouldBlockWorkspaceForBilling(actor({ billingStatus: status }), "/api/v1/contacts"), false);
  }
});

test("super-admin and billing-exempt routes bypass the billing gate", () => {
  assert.equal(shouldBlockWorkspaceForBilling(actor({ isSuperAdmin: true, billingStatus: "expired" }), "/api/v1/contacts"), false);
  for (const path of ["/api/v1/me", "/api/v1/billing", "/api/v1/billing/checkout-session", "/api/v1/invitations/accept", "/api/v1/invitations/abc"]) {
    assert.equal(isBillingExemptApiPath(path), true);
    assert.equal(shouldBlockWorkspaceForBilling(actor({ billingStatus: "pending" }), path), false);
  }
});