/* Seat Oracle: predicts how full a route usually is at this hour from the
 * crowd reports people have already sent. */

import { OCCUPANCY_META, weightOf } from './crowd';
import type { CrowdMap, Occupancy } from './crowd';

export interface SeatPrediction {
  route: string;
  hour: number;
  occ: Occupancy;
  label: string;
  confidence: number;
  reports: number;
}

/**
 * Aggregate occupancy votes for a route within ±1 hour of `hour`.
 * Votes at the exact hour weigh full, neighbouring hours half.
 */
export function seatOracle(route: string, hour: number, all: CrowdMap): SeatPrediction | null {
  const r = String(route || '').trim().toUpperCase();
  if (!r) return null;
  const counts: Record<string, number> = {};
  let reports = 0;
  for (const reg of Object.keys(all)) {
    for (const v of all[reg]?.votes || []) {
      if (!v.occ || !v.route) continue;
      if (v.route.toUpperCase() !== r) continue;
      const h = new Date(v.ts).getHours();
      const dist = Math.min(Math.abs(h - hour), 24 - Math.abs(h - hour));
      if (dist > 1) continue;
      const w = weightOf(v) * (dist === 0 ? 1 : 0.5);
      counts[v.occ] = (counts[v.occ] || 0) + w;
      reports++;
    }
  }
  if (reports < 2) return null;
  const sorted = Object.entries(counts).sort((a, b) => b[1] - a[1]);
  const top = sorted[0];
  if (!top) return null;
  const total = sorted.reduce((sum, [, n]) => sum + n, 0);
  const occ = top[0] as Occupancy;
  return {
    route: r,
    hour,
    occ,
    label: OCCUPANCY_META[occ].label,
    confidence: Math.round((top[1] / total) * 100),
    reports,
  };
}
