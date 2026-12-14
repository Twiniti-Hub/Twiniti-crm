import assert from "node:assert/strict";
import test from "node:test";
import type { AppEnv } from "@twiniti/config";
import type { Db } from "@twiniti/db";
import {
  BILLING_RESYNC_SWEEP_BATCH_LIMIT,
  billingResyncSweepOrderBy,
  formatBillingResyncFailureLog,
  formatResyncError,
  runBillingResyncSweep,
  selectOrganizationIdsNeedingBillingResync
} from "./billing-resync-sweep.js";

const UUID_LIKE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

test("formatResyncError exposes status code without surfacing error message", () => {
  const error = new Error("organizationId=cafebabe-1234 query failed") as Error & { statusCode: number };
  error.statusCode = 409;
  assert.deepEqual(formatResyncError(error), { errorClass: "Error", errorCode: "409" });
  const line = formatBillingResyncFailureLog("eu", error);
  assert.match(line, /errorClass=Error errorCode=409/);
  assert.doesNotMatch(line, UUID_LIKE);
  assert.doesNotMatch(line, /organizationId/);
});

test("selectOrganizationIdsNeedingBillingResync sorts by organization billing updatedAt", async () => {
  const expectedOrder = billingResyncSweepOrderBy();
  let orderByArg: unknown;
  const chain = {
    from: () => chain,
    where: () => chain,
    orderBy: (value: unknown) => {
      orderByArg = value;
      return chain;
    },
    limit: (value: number) => {
      assert.equal(value, BILLING_RESYNC_SWEEP_BATCH_LIMIT);
      return Promise.resolve([{ organizationId: "00000000-0000-4000-8000-000000000001" }]);
    }
  };
  const db = { select: () => chain } as unknown as Db;
  const rows = await selectOrganizationIdsNeedingBillingResync(db, new Date("2026-01-10T12:00:00Z"));
  assert.equal(rows.length, 1);
  assert.deepEqual(orderByArg, expectedOrder);
});

test("runBillingResyncSweep bumps updatedAt on failure and logs without organization identifiers", async () => {
  const logs: string[] = [];
  const originalLog = console.log;
  console.log = (message?: unknown) => {
    logs.push(String(message));
  };

  const orgId = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";
  let touchCount = 0;
  const db = {
    select: () => ({
      from: () => ({
        where: () => ({
          orderBy: () => ({
            limit: () => Promise.resolve([{ organizationId: orgId }])
          })
        })
      })
    })
  } as unknown as Db;

  const resync = async () => {
    const error = new Error(`sync failed for ${orgId}?secret=1`) as Error & { statusCode: number };
    error.statusCode = 503;
    throw error;
  };

  try {
    const result = await runBillingResyncSweep(db, {} as AppEnv, {
      region: "uk",
      resync: resync as never,
      touchOnFailure: async () => {
        touchCount += 1;
      }
    });
    assert.equal(result.failed, 1);
    assert.equal(touchCount, 1);
    assert.equal(logs.length, 2);
    for (const line of logs) {
      assert.doesNotMatch(line, UUID_LIKE);
      assert.doesNotMatch(line, /secret=/i);
    }
    assert.match(logs[0], /region=uk errorClass=Error errorCode=503/);
  } finally {
    console.log = originalLog;
  }
});