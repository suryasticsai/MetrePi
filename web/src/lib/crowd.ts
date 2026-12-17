/* Crowd-sourced bus data: route-number suggestions and occupancy votes.
 * Written locally first, then shared through the backend so every device sees
 * the same reports. Confidence shows how many people agree. */

import { api, isConfigured } from './api';

export type Occupancy = 'none' | 'seats' | 'busy' | 'full';

export interface CrowdVote {
  id?: string;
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
const REMOTE_KEY = 'mp.crowd.remote.v1';
const OCC_TTL_MS = 2 * 3600_000;
const DAY_MS = 24 * 3600_000;
const MAX_VOTES = 60;

export type CrowdMap = Record<string, CrowdEntry>;

// localStorage when available; an in-memory map keeps this testable (SSR/node).
const mem = new Map<string, string>();
function kvGet(k: string): string | null {
  try { return globalThis.localStorage?.getItem(k) ?? mem.get(k) ?? null; } catch { return mem.get(k) ?? null; }
}
function kvSet(k: string, v: string) {
  mem.set(k, v);
  try { globalThis.localStorage?.setItem(k, v); } catch { /* storage blocked */ }
}

function parseMap(raw: string | null): CrowdMap {
  try { return JSON.parse(raw || '{}') as CrowdMap; } catch { return {}; }
}

export function loadCrowd(): CrowdMap {
  return parseMap(kvGet(KEY));
}

function saveCrowd(all: CrowdMap) {
  kvSet(KEY, JSON.stringify(all));
}

/** Reports pulled from the shared backend (cached for offline use). */
export function loadRemoteCrowd(): CrowdMap {
  return parseMap(kvGet(REMOTE_KEY));
}

function voteKey(v: CrowdVote): string {
  return v.id || `${v.route || v.occ || 'x'}-${v.ts}`;
}

/** Local + shared reports, de-duplicated by vote id. */
export function mergeCrowd(local: CrowdMap, remote: CrowdMap): CrowdMap {
  const out: CrowdMap = {};
  for (const reg of new Set([...Object.keys(local), ...Object.keys(remote)])) {
    const seen = new Set<string>();
    const votes: CrowdVote[] = [];
    for (const v of [...(remote[reg]?.votes || []), ...(local[reg]?.votes || [])]) {
      const k = voteKey(v);
      if (seen.has(k)) continue;
      seen.add(k);
      votes.push(v);
    }
    votes.sort((a, b) => a.ts - b.ts);
    out[reg] = { votes: votes.slice(-MAX_VOTES) };
  }
  return out;
}

let current: CrowdMap = mergeCrowd(loadCrowd(), loadRemoteCrowd());

export function crowdSnapshot(): CrowdMap { return current; }

function refresh() {
  current = mergeCrowd(loadCrowd(), loadRemoteCrowd());
  return current;
}

const newId = () => `v-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

function pushVote(reg: string, vote: CrowdVote): CrowdMap {
  const all = loadCrowd();
  const entry = all[reg] || { votes: [] };
  entry.votes = [...entry.votes, { ...vote, id: vote.id || newId() }].slice(-MAX_VOTES);
  all[reg] = entry;
  saveCrowd(all);
  return refresh();
}

/** Add a route-number suggestion; returns the updated merged map. */
export function suggestRoute(reg: string, route: string): CrowdMap {
  const clean = route.trim().toUpperCase().slice(0, 12);
  if (!clean) return crowdSnapshot();
  return pushVote(reg, { route: clean, ts: Date.now() });
}

/** Vote on how full a bus is; returns the updated merged map. */
export function voteOccupancy(reg: string, occ: Occupancy): CrowdMap {
  return pushVote(reg, { occ, ts: Date.now() });
}

/** Last vote added for a bus (used to send it to the shared backend). */
export function lastVoteFor(reg: string, all: CrowdMap = loadCrowd()): CrowdVote | undefined {
  const votes = all[reg]?.votes || [];
  return votes[votes.length - 1];
}

/**
 * Share the latest local vote for a bus with everyone.
 * Resolves true when the backend accepted it, false when it stayed local.
 */
export async function shareVote(reg: string, pos?: { lat: number; lon: number }): Promise<boolean> {
  if (!isConfigured()) return false;
  const v = lastVoteFor(reg);
  if (!v || !v.id) return false;
  try {
    await api.saveCrowdReport({ id: v.id, reg, route: v.route, occ: v.occ === 'none' ? undefined : v.occ, lat: pos?.lat, lon: pos?.lon });
    return true;
  } catch {
    return false;
  }
}

/** Pull shared reports and merge them with this device's. */
export async function syncCrowd(): Promise<CrowdMap> {
  if (!isConfigured()) return crowdSnapshot();
  try {
    const rows = await api.listCrowdReports(Date.now() - DAY_MS);
    const remote: CrowdMap = {};
    for (const r of rows || []) {
      const reg = String(r.reg || '').toUpperCase();
      if (!reg) continue;
      const entry = remote[reg] || { votes: [] };
      entry.votes.push({
        id: r.id,
        route: r.route || undefined,
        occ: (r.occ as Occupancy) || undefined,
        ts: Number(r.at) || 0,
      });
      remote[reg] = entry;
    }
    kvSet(REMOTE_KEY, JSON.stringify(remote));
    return refresh();
  } catch {
    return crowdSnapshot();
  }
}

/** Most-voted route for a bus in the last day, if any. */
export function crowdRouteOf(reg: string, all: CrowdMap = crowdSnapshot()): string | undefined {
  return routeSuggestions(reg, all)[0]?.route;
}

/** Route votes for a bus in the last day, most voted first. */
export function routeSuggestions(reg: string, all: CrowdMap = crowdSnapshot()): Array<{ route: string; votes: number }> {
  const votes = (all[reg]?.votes || []).filter((v) => v.route && Date.now() - v.ts < DAY_MS);
  const counts = new Map<string, number>();
  votes.forEach((v) => counts.set(v.route!, (counts.get(v.route!) || 0) + 1));
  return [...counts.entries()].map(([route, n]) => ({ route, votes: n })).sort((a, b) => b.votes - a.votes);
}

/** Latest occupancy vote within the freshness window, else 'none'. */
export function occupancyOf(reg: string, all: CrowdMap = crowdSnapshot()): Occupancy {
  const votes = (all[reg]?.votes || []).filter((v) => v.occ && Date.now() - v.ts < OCC_TTL_MS);
  const last = votes[votes.length - 1];
  return last?.occ || 'none';
}

export function occupancyVotes(reg: string, all: CrowdMap = crowdSnapshot()): number {
  return (all[reg]?.votes || []).filter((v) => v.occ && Date.now() - v.ts < OCC_TTL_MS).length;
}

export interface Breakdown {
  counts: Record<string, number>;
  total: number;
  leader?: string;
  confidence: number; // 0-100: share of reports agreeing with the leader
}

function breakdown(values: string[]): Breakdown {
  const counts: Record<string, number> = {};
  values.forEach((v) => { counts[v] = (counts[v] || 0) + 1; });
  const sorted = Object.entries(counts).sort((a, b) => b[1] - a[1]);
  const total = values.length;
  const leader = sorted[0]?.[0];
  return { counts, total, leader, confidence: total ? Math.round((sorted[0]![1] / total) * 100) : 0 };
}

/** How strongly people agree on the occupancy of a bus. */
export function occupancyBreakdown(reg: string, all: CrowdMap = crowdSnapshot()): Breakdown {
  const vals = (all[reg]?.votes || []).filter((v) => v.occ && Date.now() - v.ts < OCC_TTL_MS).map((v) => v.occ!) as string[];
  return breakdown(vals);
}

/** How strongly people agree on the route number of a bus. */
export function routeBreakdown(reg: string, all: CrowdMap = crowdSnapshot()): Breakdown {
  const vals = (all[reg]?.votes || []).filter((v) => v.route && Date.now() - v.ts < DAY_MS).map((v) => v.route!) as string[];
  return breakdown(vals);
}

/** Summary of today's crowd reports for the Transit screen. */
export function todaySummary(all: CrowdMap = crowdSnapshot()): { routeReports: number; occReports: number; byOcc: Record<Occupancy, number> } {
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
