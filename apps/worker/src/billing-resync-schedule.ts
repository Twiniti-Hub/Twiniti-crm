import type { RegionCode } from "@twiniti/contracts";

export function regionsDueForBillingResync(
  regions: RegionCode[],
  nowMs: number,
  lastRunByRegion: Readonly<Partial<Record<RegionCode, number>>>,
  intervalMs: number
): RegionCode[] {
  return regions.filter((region) => nowMs - (lastRunByRegion[region] ?? 0) >= intervalMs);
}