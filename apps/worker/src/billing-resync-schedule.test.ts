import assert from "node:assert/strict";
import test from "node:test";
import { regionsDueForBillingResync, shouldRunBillingResyncSweepForRegion } from "./billing-resync-schedule.js";

test("billing resync sweep runs independently per region each tick", () => {
  const interval = 7 * 60_000;
  const base = interval + 100_000;
  const due = regionsDueForBillingResync(["us", "eu", "uk"], base, {}, interval);
  assert.deepEqual(due.sort(), ["eu", "uk", "us"]);

  const afterUsOnly = regionsDueForBillingResync(
    ["us", "eu", "uk"],
    base + interval - 1,
    { us: base },
    interval
  );
  assert.deepEqual(afterUsOnly.sort(), ["eu", "uk"]);

  const noneDue = regionsDueForBillingResync(
    ["us", "eu", "uk"],
    base + interval - 1,
    { us: base, eu: base, uk: base },
    interval
  );
  assert.deepEqual(noneDue, []);

  const allDueAgain = regionsDueForBillingResync(
    ["us", "eu", "uk"],
    base + interval,
    { us: base, eu: base, uk: base },
    interval
  );
  assert.deepEqual(allDueAgain.sort(), ["eu", "uk", "us"]);
});

test("shouldRunBillingResyncSweepForRegion respects per-region schedule and in-flight guard", () => {
  const interval = 7 * 60_000;
  const base = interval + 50_000;
  const lastRunByRegion = { us: base, eu: base - interval, uk: base - interval } as const;

  assert.equal(
    shouldRunBillingResyncSweepForRegion({
      region: "us",
      nowMs: base + interval,
      lastRunByRegion,
      intervalMs: interval,
      runningRegions: new Set()
    }),
    true
  );

  assert.equal(
    shouldRunBillingResyncSweepForRegion({
      region: "us",
      nowMs: base + 1,
      lastRunByRegion,
      intervalMs: interval,
      runningRegions: new Set()
    }),
    false
  );

  assert.equal(
    shouldRunBillingResyncSweepForRegion({
      region: "eu",
      nowMs: base + 1,
      lastRunByRegion,
      intervalMs: interval,
      runningRegions: new Set(["eu"])
    }),
    false
  );

  assert.equal(
    shouldRunBillingResyncSweepForRegion({
      region: "uk",
      nowMs: base + 1,
      lastRunByRegion,
      intervalMs: interval,
      runningRegions: new Set()
    }),
    true
  );
});