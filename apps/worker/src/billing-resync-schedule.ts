import type { RegionCode } from "@twiniti/contracts";

export function regionsDueForBillingResync(
  regions: RegionCode[],
  nowMs: number,
  lastRunByRegion: Readonly<Partial<Record<RegionCode, number>>>,
  intervalMs: number
): RegionCode[] {
  return regions.filter((region) => nowMs - (lastRunByRegion[region] ?? 0) >= intervalMs);
}

export function shouldRunBillingResyncSweepForRegion(input: {
  region: RegionCode;
  nowMs: number;
  lastRunByRegion: Readonly<Partial<Record<RegionCode, number>>>;
  intervalMs: number;
  runningRegions: ReadonlySet<RegionCode>;
}): boolean {
  const due = regionsDueForBillingResync(
    [input.region],
    input.nowMs,
    input.lastRunByRegion,
    input.intervalMs
  );
  return due.includes(input.region) && !input.runningRegions.has(input.region);
}