import assert from "node:assert/strict";
import test from "node:test";
import { organizationNeedsBillingResync } from "./billing-resync-sweep.js";

const now = new Date("2026-01-10T12:00:00Z");

test("billing resync sweep picks overdue trialing and grace-expired active workspaces only", () => {
  const rows = [
    { organizationId: "trial-overdue", status: "trialing", trialEnd: new Date("2026-01-09T12:00:00Z"), currentPeriodEnd: null, stripeSubscriptionId: "sub_1" },
    { organizationId: "trial-future", status: "trialing", trialEnd: new Date("2026-01-11T12:00:00Z"), currentPeriodEnd: null, stripeSubscriptionId: "sub_2" },
    { organizationId: "active-grace", status: "active", trialEnd: null, currentPeriodEnd: new Date("2026-01-09T06:00:00Z"), stripeSubscriptionId: "sub_3" },
    { organizationId: "active-fresh", status: "active", trialEnd: null, currentPeriodEnd: new Date("2026-01-10T11:00:00Z"), stripeSubscriptionId: "sub_4" },
    { organizationId: "past-due", status: "past_due", trialEnd: null, currentPeriodEnd: new Date("2026-01-01T00:00:00Z"), stripeSubscriptionId: "sub_5" },
    { organizationId: "no-sub", status: "trialing", trialEnd: new Date("2026-01-01T00:00:00Z"), currentPeriodEnd: null, stripeSubscriptionId: null }
  ];
  const selected = rows.filter((row) => organizationNeedsBillingResync(row, now)).map((row) => row.organizationId);
  assert.deepEqual(selected.sort(), ["active-grace", "trial-overdue"]);
});