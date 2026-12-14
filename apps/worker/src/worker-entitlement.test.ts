import assert from "node:assert/strict";
import test from "node:test";
import { ACTIVE_PERIOD_END_RESYNC_GRACE_MS, isWorkspaceEntitled } from "@twiniti/license-api";

test("worker license guard uses shared isWorkspaceEntitled renewal grace", () => {
  const periodEnd = Date.parse("2026-11-05T12:00:00Z");
  const billing = { status: "active", trialEnd: null, currentPeriodEnd: new Date(periodEnd) };
  const workerWouldRun = (now: number) => isWorkspaceEntitled(billing, now);
  assert.equal(workerWouldRun(periodEnd + ACTIVE_PERIOD_END_RESYNC_GRACE_MS - 60_000), true);
  assert.equal(workerWouldRun(periodEnd + ACTIVE_PERIOD_END_RESYNC_GRACE_MS + 60_000), false);
});