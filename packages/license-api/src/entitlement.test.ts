import test from "node:test";
import assert from "node:assert/strict";
import {
  ACTIVE_PERIOD_END_RESYNC_GRACE_MS,
  isWorkspaceEntitled,
  isWorkspacePeriodExpired,
  localEntitlement,
  recordVerification
} from "./entitlement.js";

const now = Date.parse("2026-11-05T12:00:00Z");
const billing = { status: "trialing", stripeSubscriptionStatus: "trialing", stripeSubscriptionId: "sub_test", trialStart: new Date(now - 3600000), trialEnd: new Date(now + 6 * 86400000), currentPeriodEnd: null };
const allow = { decision: "allow" as const, reasonCode: "LICENSE_VALID", organizationId: "org", userId: "user" };

test("confirmed new trial grants bounded access while provisioning is pending", () => {
  const result = localEntitlement(billing, null, now);
  assert.equal(result.billingStatus, "trialing");
  assert.equal(result.warning?.graceUntil, new Date(now + 23 * 3600000).toISOString());
  assert.equal(localEntitlement(billing, null, now + 24 * 3600000).billingStatus, "license_unavailable");
});
test("isWorkspaceEntitled treats trialEnd equal to now as expired", () => {
  const boundary = Date.parse("2026-11-05T12:00:00Z");
  const row = {
    status: "trialing",
    trialEnd: new Date(boundary),
    currentPeriodEnd: null
  };
  assert.equal(isWorkspacePeriodExpired(row, boundary), true);
  assert.equal(isWorkspaceEntitled(row, boundary), false);
  assert.equal(isWorkspaceEntitled(row, boundary - 1), true);
});

test("isWorkspaceEntitled renewal grace for active subscriptions", () => {
  const periodEnd = Date.parse("2026-11-05T12:00:00Z");
  const row = { status: "active", trialEnd: null, currentPeriodEnd: new Date(periodEnd) };
  const twoHoursFiftyNine = periodEnd + ACTIVE_PERIOD_END_RESYNC_GRACE_MS - 60_000;
  const threeHoursOne = periodEnd + ACTIVE_PERIOD_END_RESYNC_GRACE_MS + 60_000;
  assert.equal(isWorkspaceEntitled(row, twoHoursFiftyNine), true);
  assert.equal(isWorkspaceEntitled(row, threeHoursOne), false);
});

test("isWorkspaceEntitled locks failed-payment statuses immediately", () => {
  const periodEnd = Date.parse("2026-11-05T12:00:00Z");
  const soonAfter = periodEnd + 60_000;
  for (const status of ["past_due", "canceled", "unpaid", "pending"] as const) {
    assert.equal(
      isWorkspaceEntitled({ status, trialEnd: null, currentPeriodEnd: new Date(periodEnd) }, soonAfter),
      false
    );
  }
});

test("localEntitlement applies active renewal grace for web and API-key paths", () => {
  const periodEnd = Date.parse("2026-11-05T12:00:00Z");
  const activeBilling = {
    status: "active",
    stripeSubscriptionStatus: "active",
    stripeSubscriptionId: "sub_active",
    trialStart: null,
    trialEnd: null,
    currentPeriodEnd: new Date(periodEnd)
  };
  const verified = recordVerification(null, allow, periodEnd - 60_000);
  const inGrace = localEntitlement(
    activeBilling,
    verified,
    periodEnd + ACTIVE_PERIOD_END_RESYNC_GRACE_MS - 60_000
  );
  assert.equal(inGrace.billingStatus, "active");
  const locked = localEntitlement(
    activeBilling,
    verified,
    periodEnd + ACTIVE_PERIOD_END_RESYNC_GRACE_MS + 60_000
  );
  assert.equal(locked.billingStatus, "expired");
  assert.equal(localEntitlement({ ...activeBilling, status: "past_due" }, null, periodEnd + 60_000).billingStatus, "past_due");
  const trialAtEnd = { ...billing, trialEnd: new Date(periodEnd), trialStart: new Date(periodEnd - 86400000) };
  assert.equal(localEntitlement(trialAtEnd, null, periodEnd).billingStatus, "expired");
});

test("unconfirmed or ended Stripe trials never grant temporary access", () => {
  assert.equal(localEntitlement({ ...billing, stripeSubscriptionId: null }, null, now).billingStatus, "license_unavailable");
  assert.equal(localEntitlement({ ...billing, trialEnd: new Date(now - 1) }, null, now).billingStatus, "expired");
});
test("rollout preserves existing organization denials but can recover missing provisioning", () => {
  assert.equal(localEntitlement({ ...billing, licenseDecision: "deny", licenseReasonCode: "LICENSE_REVOKED" }, null, now).billingStatus, "license_denied");
  assert.equal(localEntitlement({ ...billing, licenseDecision: "deny", licenseReasonCode: "LICENSE_OR_USER_NOT_FOUND" }, null, now).billingStatus, "trialing");
});
test("retry preserves last allowance and cannot renew grace", () => {
  const verified = recordVerification(null, allow, now);
  const retry = recordVerification(verified, { ...allow, decision: "retry", reasonCode: "LICENSE_API_UNAVAILABLE" }, now + 3600000);
  assert.equal(retry.checkedAt, verified.checkedAt);
  assert.equal(localEntitlement(billing, retry, now + 3600000).billingStatus, "trialing");
  assert.equal(localEntitlement(billing, retry, now + 86400000).billingStatus, "license_unavailable");
});
test("explicit denial remains enforced during subsequent outages and missing-user responses", () => {
  for (const decision of ["deny", "restricted"] as const) {
    const denied = recordVerification(null, { ...allow, decision, reasonCode: "LICENSE_REVOKED" }, now);
    const missing = recordVerification(denied, { ...allow, decision: "deny", reasonCode: "LICENSE_OR_USER_NOT_FOUND" }, now + 1);
    assert.equal(localEntitlement(billing, missing, now + 2).billingStatus, decision === "deny" ? "license_denied" : "restricted");
  }
});
test("successful verification clears warning; explicit expiry overrides allowance", () => {
  const verified = recordVerification(null, allow, now);
  assert.equal(localEntitlement(billing, verified, now).warning, null);
  assert.equal(localEntitlement(billing, recordVerification(null, { ...allow, expiresAt: new Date(now - 1).toISOString() }, now), now).billingStatus, "license_denied");
});
