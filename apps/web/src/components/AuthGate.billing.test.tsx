import assert from "node:assert/strict";
import test from "node:test";
import { billingGateRedirectPath } from "../lib/authFlow.js";
import type { Me } from "../lib/me.js";

const baseMe: Me = {
  type: "user",
  id: "user-1",
  organizationId: "org-1",
  needsSetup: false,
  isSuperAdmin: false,
  primaryEmailVerified: true
};

test("AuthGate billing cage redirects non-billing routes to /billing for locked workspaces", () => {
  const locked: Me = { ...baseMe, billingStatus: "expired" };
  assert.equal(billingGateRedirectPath(locked, "/overview"), "/billing");
  assert.equal(billingGateRedirectPath(locked, "/contacts"), "/billing");
  assert.equal(billingGateRedirectPath(locked, "/billing"), null);
  assert.equal(billingGateRedirectPath(locked, "/accept-invite/token"), null);
  assert.equal(billingGateRedirectPath({ ...baseMe, billingStatus: "trialing" }, "/overview"), null);
  assert.equal(billingGateRedirectPath({ ...baseMe, isSuperAdmin: true, billingStatus: "expired" }, "/overview"), null);
});