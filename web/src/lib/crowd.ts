/* Crowd-sourced bus data: route-number suggestions and occupancy votes.
 * Stored on this device first (no account needed); can be synced later. */

export type Occupancy = 'none' | 'seats' | 'busy' | 'full';

export interface CrowdVote {
  route?: string;
  occ?: Occupancy;
  ts: number;
}

export interface CrowdEntry {
  votes: CrowdVote[];
}

export const OCCUPANCY_META: Record<Occupancy, { label: string; short: string; color: string }> = {
  none: { label: 'Not updated', short: 'No info', color: '#12b3c7' },
  seats: { label: 'Seats available', short: 'Seats', color: '#16a34a' },
  busy: { label: 'Mostly occupied', short: 'Busy', color: '#f97316' },
  full: { label: 'Fully occupied', short: 'Full', color: '#cf222e' },
};

const KEY = 'mp.crowd.v1';
const OCC_TTL_MS = 2 * 3600_000;
const DAY_MS = 24 * 3600_000;
const MAX_VOTES = 30;

type CrowdMap = Record<string, CrowdEntry>;

// localStorage when available; an in-memory map keeps this testable (SSR/node).
const mem = new Map<string, string>();
function kvGet(k: string): string | null {
  try { return globalThis.localStorage?.getItem(k) ?? mem.get(k) ?? null; } catch { return mem.get(k) ?? null; }
}
function kvSet(k: string, v: string) {
  mem.set(k, v);
  try { globalThis.localStorage?.setItem(k, v); } catch { /* storage blocked */ }
}

export function loadCrowd(): CrowdMap {
  try { return JSON.parse(kvGet(KEY) || '{}') as CrowdMap; } catch { return {}; }
}

function saveCrowd(all: CrowdMap) {
  kvSet(KEY, JSON.stringify(all));
}

function pushVote(reg: string, vote: CrowdVote): CrowdMap {
  const all = loadCrowd();
  const entry = all[reg] || { votes: [] };
  entry.votes = [...entry.votes, vote].slice(-MAX_VOTES);
  all[reg] = entry;
  saveCrowd(all);
  return all;
}

/** Add a route-number suggestion; returns the updated map. */
export function suggestRoute(reg: string, route: string): CrowdMap {
  const clean = route.trim().toUpperCase().slice(0, 12);
  if (!clean) return loadCrowd();
  return pushVote(reg, { route: clean, ts: Date.now() });
}

/** Vote on how full a bus is; returns the updated map. */
export function voteOccupancy(reg: string, occ: Occupancy): CrowdMap {
  return pushVote(reg, { occ, ts: Date.now() });
}

/** Most-voted route for a bus in the last day, if any. */
export function crowdRouteOf(reg: string, all: CrowdMap = loadCrowd()): string | undefined {
  const votes = (all[reg]?.votes || []).filter((v) => v.route && Date.now() - v.ts < DAY_MS);
  if (!votes.length) return undefined;
  const counts = new Map<string, number>();
  votes.forEach((v) => counts.set(v.route!, (counts.get(v.route!) || 0) + 1));
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
}

/** Route votes for a bus in the last day, most voted first. */
export function routeSuggestions(reg: string, all: CrowdMap = loadCrowd()): Array<{ route: string; votes: number }> {
  const votes = (all[reg]?.votes || []).filter((v) => v.route && Date.now() - v.ts < DAY_MS);
  const counts = new Map<string, number>();
  votes.forEach((v) => counts.set(v.route!, (counts.get(v.route!) || 0) + 1));
  return [...counts.entries()].map(([route, n]) => ({ route, votes: n })).sort((a, b) => b.votes - a.votes);
}

/** Latest occupancy vote within the freshness window, else 'none'. */
export function occupancyOf(reg: string, all: CrowdMap = loadCrowd()): Occupancy {
  const votes = (all[reg]?.votes || []).filter((v) => v.occ && Date.now() - v.ts < OCC_TTL_MS);
  const last = votes[votes.length - 1];
  return last?.occ || 'none';
}

export function occupancyVotes(reg: string, all: CrowdMap = loadCrowd()): number {
  return (all[reg]?.votes || []).filter((v) => v.occ && Date.now() - v.ts < OCC_TTL_MS).length;
}

/** Summary of today's crowd reports for the Transit screen. */
export function todaySummary(all: CrowdMap = loadCrowd()): { routeReports: number; occReports: number; byOcc: Record<Occupancy, number> } {
  const byOcc: Record<Occupancy, number> = { none: 0, seats: 0, busy: 0, full: 0 };
  let routeReports = 0;
  let occReports = 0;
  for (const reg of Object.keys(all)) {
    const r = crowdRouteOf(reg, all);
    if (r) routeReports++;
    const o = occupancyOf(reg, all);
    if (o !== 'none') { occReports++; byOcc[o]++; }
  }
  return { routeReports, occReports, byOcc };
}
