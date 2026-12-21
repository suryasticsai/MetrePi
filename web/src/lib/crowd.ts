/* Crowd-sourced bus data: route-number suggestions and occupancy votes.
 * Written locally first, then shared through the backend so every device sees
 * the same reports. Confidence shows how many people agree. */

import { api, isConfigured } from './api';

export type Occupancy = 'none' | 'seats' | 'busy' | 'full';
export type BusType = 'ordinary' | 'metro-express' | 'metro-deluxe' | 'other';

export const BUS_TYPE_META: Record<BusType, { label: string; short: string; color: string }> = {
  ordinary: { label: 'Ordinary', short: 'ORD', color: '#0b6b3a' },
  'metro-express': { label: 'Metro Express', short: 'MEX', color: '#0969da' },
  'metro-deluxe': { label: 'Metro Deluxe', short: 'MDL', color: '#8250df' },
  other: { label: 'Other', short: 'OTH', color: '#6b7280' },
};

export interface CrowdVote {
  id?: string;
  route?: string;
  occ?: Occupancy;
  ts: number;
  /** Bus position when reported (expires the report if the bus moves away). */
  lat?: number;
  lon?: number;
  /** Driver/conductor reports carry more weight. */
  role?: 'driver' | 'passenger' | 'admin';
  /** Service class of the bus (Ordinary / Metro Express / Metro Deluxe / Other). */
  busType?: BusType;
  /** Server-computed reputation weight (1 = new reporter). */
  weight?: number;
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
const ROUTE_KEY = 'mp.crowdRoutes.v1';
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
export function suggestRoute(reg: string, route: string, pos?: { lat: number; lon: number }, role?: CrowdVote['role']): CrowdMap {
  const clean = route.trim().toUpperCase().slice(0, 12);
  if (!clean) return crowdSnapshot();
  try {
    const seen = JSON.parse(kvGet(ROUTE_KEY) || '{}') as Record<string, { route: string; ts: number }>;
    seen[reg] = { route: clean, ts: Date.now() };
    kvSet(ROUTE_KEY, JSON.stringify(seen));
  } catch { /* ignore */ }
  return pushVote(reg, { route: clean, ts: Date.now(), lat: pos?.lat, lon: pos?.lon, role });
}

/** Last route this device suggested for a bus (kept even if votes are merged away). */
export function rememberedRouteOf(reg: string): string | undefined {
  try {
    const seen = JSON.parse(kvGet(ROUTE_KEY) || '{}') as Record<string, { route: string; ts: number }>;
    const hit = seen[reg];
    return hit && Date.now() - hit.ts < DAY_MS ? hit.route : undefined;
  } catch { return undefined; }
}

/** Crowd route with the remembered fallback, so a refresh never loses your update. */
export function bestRouteOf(reg: string, all: CrowdMap = crowdSnapshot()): string | undefined {
  return crowdRouteOf(reg, all) || rememberedRouteOf(reg);
}

export interface VoteOpts {
  pos?: { lat: number; lon: number };
  role?: CrowdVote['role'];
}

/** Vote on how full a bus is; returns the updated merged map. */
export function voteOccupancy(reg: string, occ: Occupancy, opts: VoteOpts = {}): CrowdMap {
  return pushVote(reg, { occ, ts: Date.now(), lat: opts.pos?.lat, lon: opts.pos?.lon, role: opts.role });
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
    await api.saveCrowdReport({
      id: v.id, reg, route: v.route, occ: v.occ === 'none' ? undefined : v.occ,
      lat: v.lat ?? pos?.lat, lon: v.lon ?? pos?.lon, role: v.role, busType: v.busType,
    });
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
        lat: r.lat != null && r.lat !== '' ? Number(r.lat) : undefined,
        lon: r.lon != null && r.lon !== '' ? Number(r.lon) : undefined,
        role: (r.role as CrowdVote['role']) || undefined,
        busType: (r.busType as BusType) || undefined,
        weight: r.weight != null ? Number(r.weight) : undefined,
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

/** Reports stop counting once the bus has moved far from where they were made. */
const MOVE_M = 800;

function metersBetween(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const R = 6371000;
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLon = rad(b.lon - a.lon);
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}

function freshVotes(reg: string, all: CrowdMap, key: 'occ' | 'route', ttl: number, at?: { lat: number; lon: number }): CrowdVote[] {
  return (all[reg]?.votes || []).filter((v) => {
    if (!v[key] || Date.now() - v.ts >= ttl) return false;
    if (at && v.lat != null && v.lon != null && metersBetween(at, { lat: v.lat, lon: v.lon }) > MOVE_M) return false;
    return true;
  });
}

/** Weight of a report: driver confirmations and accurate reporters count more. */
export function weightOf(v: CrowdVote): number {
  if (v.weight != null && Number.isFinite(v.weight)) return Math.max(0.2, v.weight);
  return v.role === 'driver' ? 2.5 : 1;
}

/** Vote on the service class; returns the updated merged map. */
export function voteBusType(reg: string, busType: BusType, opts: VoteOpts = {}): CrowdMap {
  return pushVote(reg, { busType, ts: Date.now(), lat: opts.pos?.lat, lon: opts.pos?.lon, role: opts.role });
}

/** Latest bus type reported in the last day, if any. */
export function busTypeOf(reg: string, all: CrowdMap = crowdSnapshot()): BusType | undefined {
  const votes = (all[reg]?.votes || []).filter((v) => v.busType && Date.now() - v.ts < DAY_MS);
  return votes[votes.length - 1]?.busType;
}

/** When and how many people last updated occupancy (honest "last updated"). */
export function occupancyLast(reg: string, all: CrowdMap = crowdSnapshot()): { at?: number; votes: number } {
  const votes = freshVotes(reg, all, 'occ', OCC_TTL_MS);
  return { at: votes[votes.length - 1]?.ts, votes: votes.length };
}

/** Latest occupancy vote within the freshness window, else 'none'. */
export function occupancyOf(reg: string, all: CrowdMap = crowdSnapshot(), at?: { lat: number; lon: number }): Occupancy {
  const votes = freshVotes(reg, all, 'occ', OCC_TTL_MS, at);
  const last = votes[votes.length - 1];
  return last?.occ || 'none';
}

export function occupancyVotes(reg: string, all: CrowdMap = crowdSnapshot(), at?: { lat: number; lon: number }): number {
  return freshVotes(reg, all, 'occ', OCC_TTL_MS, at).length;
}

export interface BusFieldResult { crowd: CrowdMap; ok: boolean; message: string }

/** Apply one inline bus-tile action (route / occ / type) to the crowd data. */
export function applyBusField(reg: string, field: string, value: string, opts: VoteOpts = {}): BusFieldResult {
  if (field === 'route') {
    const r = value.trim().toUpperCase();
    if (!r) return { crowd: crowdSnapshot(), ok: false, message: 'Enter a bus number.' };
    return { crowd: suggestRoute(reg, r, opts.pos, opts.role), ok: true, message: `Bus number ${r} added.` };
  }
  if (field === 'occ') {
    const o = value as Occupancy;
    if (!OCCUPANCY_META[o] || o === 'none') return { crowd: crowdSnapshot(), ok: false, message: 'Pick seats, busy or full.' };
    return { crowd: voteOccupancy(reg, o, opts), ok: true, message: OCCUPANCY_META[o].label + ' reported.' };
  }
  if (field === 'type') {
    const t = value as BusType;
    if (!BUS_TYPE_META[t]) return { crowd: crowdSnapshot(), ok: false, message: 'Pick a bus type.' };
    return { crowd: voteBusType(reg, t, opts), ok: true, message: BUS_TYPE_META[t].label + ' reported.' };
  }
  return { crowd: crowdSnapshot(), ok: false, message: '' };
}

export interface Breakdown {
  counts: Record<string, number>;
  total: number;
  leader?: string;
  /** Weighted share of reports agreeing with the leader (0-100). */
  confidence: number;
  /** Where this confidence ranks among all buses with reports (0-100, higher = stronger agreement). */
  percentile?: number;
}

function breakdown(votes: CrowdVote[], key: 'occ' | 'route'): Breakdown {
  const counts: Record<string, number> = {};
  let total = 0;
  votes.forEach((v) => {
    const val = v[key]!;
    const w = weightOf(v);
    counts[val] = (counts[val] || 0) + w;
    total += w;
  });
  const sorted = Object.entries(counts).sort((a, b) => b[1] - a[1]);
  const leader = sorted[0]?.[0];
  return {
    counts,
    total: votes.length,
    leader,
    confidence: total ? Math.round((sorted[0]![1] / total) * 100) : 0,
  };
}

/** Shared confidence values, used to rank a bus against the others. */
function allConfidences(all: CrowdMap, key: 'occ' | 'route'): number[] {
  const ttl = key === 'occ' ? OCC_TTL_MS : DAY_MS;
  return Object.keys(all)
    .map((reg) => {
      const bd = breakdown(freshVotes(reg, all, key, ttl), key);
      return bd.total >= 2 ? bd.confidence : 0;
    })
    .filter((c) => c > 0);
}

function percentileOf(value: number, pool: number[]): number {
  if (!pool.length) return 0;
  const below = pool.filter((x) => x < value).length;
  return Math.round((below / pool.length) * 100);
}

/** How strongly people agree on the occupancy of a bus. */
export function occupancyBreakdown(reg: string, all: CrowdMap = crowdSnapshot(), at?: { lat: number; lon: number }): Breakdown {
  const bd = breakdown(freshVotes(reg, all, 'occ', OCC_TTL_MS, at), 'occ');
  if (bd.total >= 2) bd.percentile = percentileOf(bd.confidence, allConfidences(all, 'occ'));
  return bd;
}

/** How strongly people agree on the route number of a bus. */
export function routeBreakdown(reg: string, all: CrowdMap = crowdSnapshot()): Breakdown {
  const bd = breakdown(freshVotes(reg, all, 'route', DAY_MS), 'route');
  if (bd.total >= 2) bd.percentile = percentileOf(bd.confidence, allConfidences(all, 'route'));
  return bd;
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
