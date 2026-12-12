import { and, eq, isNotNull, lt, or } from "drizzle-orm";
import type { RegionCode } from "@twiniti/contracts";
import type { AppEnv } from "@twiniti/config";
import { organizationBilling, type Db } from "@twiniti/db";
import { ACTIVE_PERIOD_END_RESYNC_GRACE_MS } from "@twiniti/license-api";
import { resyncOrganizationBillingFromStripe } from "../../api/src/billing-subscription-sync.js";

export const BILLING_RESYNC_SWEEP_BATCH_LIMIT = 50;

export type BillingResyncCandidate = {
  organizationId: string;
  status: string;
  trialEnd: Date | null;
  currentPeriodEnd: Date | null;
  stripeSubscriptionId: string | null;
};

export function organizationNeedsBillingResync(
  row: BillingResyncCandidate,
  now: Date,
  graceMs: number = ACTIVE_PERIOD_END_RESYNC_GRACE_MS
): boolean {
  if (!row.stripeSubscriptionId) return false;
  if (row.status === "trialing" && row.trialEnd && row.trialEnd < now) return true;
  if (row.status === "active" && row.currentPeriodEnd) {
    const activeCutoff = new Date(now.getTime() - graceMs);
    if (row.currentPeriodEnd < activeCutoff) return true;
  }
  return false;
}

export function selectOrganizationIdsNeedingBillingResync(
  db: Db,
  now: Date,
  graceMs: number = ACTIVE_PERIOD_END_RESYNC_GRACE_MS
) {
  const activeCutoff = new Date(now.getTime() - graceMs);
  return db.select({ organizationId: organizationBilling.organizationId })
    .from(organizationBilling)
    .where(and(
      isNotNull(organizationBilling.stripeSubscriptionId),
      or(
        and(
          eq(organizationBilling.status, "trialing"),
          isNotNull(organizationBilling.trialEnd),
          lt(organizationBilling.trialEnd, now)
        ),
        and(
          eq(organizationBilling.status, "active"),
          isNotNull(organizationBilling.currentPeriodEnd),
          lt(organizationBilling.currentPeriodEnd, activeCutoff)
        )
      )
    ))
    .limit(BILLING_RESYNC_SWEEP_BATCH_LIMIT);
}

function formatResyncError(error: unknown): { errorClass: string; message: string } {
  if (error instanceof Error) {
    return { errorClass: error.constructor.name, message: error.message };
  }
  return { errorClass: "Error", message: "resync failed" };
}

export async function runBillingResyncSweep(
  db: Db,
  env: AppEnv,
  options: { now?: Date; region?: RegionCode } = {}
) {
  const now = options.now ?? new Date();
  const region = options.region ?? "us";
  const rows = await selectOrganizationIdsNeedingBillingResync(db, now);
  let attempted = 0;
  let succeeded = 0;
  let failed = 0;
  for (const row of rows) {
    attempted += 1;
    try {
      await resyncOrganizationBillingFromStripe(db, env, row.organizationId);
      succeeded += 1;
    } catch (error) {
      failed += 1;
      const { errorClass, message } = formatResyncError(error);
      console.log(`[worker] billing resync sweep region=${region} errorClass=${errorClass} message=${message}`);
    }
  }
  if (attempted > 0) {
    console.log(`[worker] billing resync sweep region=${region} attempted=${attempted} succeeded=${succeeded} failed=${failed}`);
  }
  return { attempted, succeeded, failed };
}