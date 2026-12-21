/* ------------------------------------------------------------------
 * TGSRTC (Hyderabad/Telangana) bus client.
 * Calls https://api.reclaim.city/transit/v1 directly (read-only, open
 * CORS, no key, 120 req/min per IP). Credit: reclaim.city.
 * ------------------------------------------------------------------ */

const TG_REST = 'https://api.reclaim.city/transit/v1';

/* Offline city graph: successful responses are cached so planning and stops
 * still work when the network drops. Live data (buses) is never served from
 * the cache unless the request itself fails. */
const CACHE_KEY = 'mp.tgCache.v1';
const CACHE_TTL: Record<string, number> = {
  '/stops': 24 * 3600_000,
  '/route': 24 * 3600_000,
  '/departures': 5 * 60_000,
  '/alerts': 30 * 60_000,
  '/plan': 60 * 60_000,
  '/buses': 0,
};
type CacheMap = Record<string, { at: number; v: unknown }>;

function readCache(): CacheMap {
  try { return JSON.parse(localStorage.getItem(CACHE_KEY) || '{}') as CacheMap; } catch { return {}; }
}
function writeCache(m: CacheMap) {
  try { localStorage.setItem(CACHE_KEY, JSON.stringify(m)); } catch { /* full/blocked */ }
}

export function clearTransitCache() {
  try { localStorage.removeItem(CACHE_KEY); } catch { /* ignore */ }
}

async function tg<T = any>(path: string, params: Record<string, unknown> = {}): Promise<T> {
  const q = new URLSearchParams({ system: 'tgsrtc' });
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '') q.set(k, String(v));
  });
  const key = path + '?' + q.toString();
  const ttl = CACHE_TTL[path] ?? 5 * 60_000;
  const cache = readCache();
  const hit = cache[key];
  if (hit && ttl > 0 && Date.now() - hit.at < ttl) return hit.v as T;

  try {
    const res = await fetch(TG_REST + path + '?' + q.toString(), {
      method: 'GET',
      headers: { 'Accept': 'application/json' },
    });
    if (!res.ok) throw new Error('Transit service unavailable (' + res.status + '). Try again in a moment.');
    const text = await res.text();
    let json: any;
    try { json = JSON.parse(text); } catch (e) {
      throw new Error('Transit service is not responding right now. Try again in a moment.');
    }
    if (json && json.error) throw new Error(String(json.error));
    cache[key] = { at: Date.now(), v: json };
    const keys = Object.keys(cache);
    if (keys.length > 120) {
      keys.sort((a, b) => (cache[a]?.at || 0) - (cache[b]?.at || 0)).slice(0, keys.length - 120).forEach((k) => delete cache[k]);
    }
    writeCache(cache);
    return json as T;
  } catch (e) {
    if (hit) return hit.v as T; // offline: last known data
    throw e;
  }
}

/** Minutes until an "HH:MM" clock time, wrapping past midnight. */
function minsUntil(hhmm?: string): number {
  if (!hhmm) return 0;
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm);
  if (!m) return 0;
  const now = new Date();
  const target = Number(m[1]) * 60 + Number(m[2]);
  const cur = now.getHours() * 60 + now.getMinutes();
  const diff = target - cur;
  return diff >= 0 ? diff : diff + 1440;
}

export interface TGStop {
  id: string;
  name: string;
  lat: number;
  lon: number;
  routes: string[];
  map?: string;
}

export interface TGDeparture {
  route: string;
  time: string;
  mins: number;
  live?: boolean;
  vehicle?: string;
  to?: string;
}

export interface TGPlanLeg {
  mode: 'walk' | 'bus';
  from: string;
  to: string;
  route?: string;
  mins: number;
  depart?: string;
  arrive?: string;
}

export interface TGPlanOption {
  label: string;
  leave?: string;
  arrive?: string;
  totalMins: number;
  buses: number;
  changes: number;
  legs: TGPlanLeg[];
}

export interface TGPlan {
  from: string;
  to: string;
  time: string;
  leave?: string;
  arrive?: string;
  totalMins: number;
  legs: TGPlanLeg[];
  buses: number;
  /** Other itineraries the planner found (for the First-Bus-Wins board). */
  alternatives?: TGPlanOption[];
}

export interface TGLiveBus {
  id: string;
  reg: string;
  lat: number;
  lon: number;
  bearing?: number;
  speed?: number;
  type?: string;
  status?: string;
  route?: string;
  fix?: number;
  distance?: number;
  map?: string;
}

export interface TGAlert {
  title: string;
  body: string;
  lat?: number;
  lon?: number;
  kind?: string;
}

export async function tgStops(q?: string, lat?: number, lon?: number, limit = 20): Promise<TGStop[]> {
  const data = await tg<{ stops?: any[]; places?: any[] }>('/stops', { q, lat, lon, limit });
  const list = Array.isArray(data.stops) ? data.stops : Array.isArray(data.places) ? data.places : [];
  return list.map((s: any) => ({
    id: String(s.id || (Array.isArray(s.stop_ids) && s.stop_ids[0]) || `${s.lat},${s.lon}`),
    name: String(s.name || 'Stop'),
    lat: Number(s.lat),
    lon: Number(s.lon),
    routes: Array.isArray(s.routes) ? s.routes.map(String) : [],
    map: s.map,
  }));
}

export async function tgDepartures(stop: string, opts: {
  time?: string; window_min?: number; route?: string; to?: string; limit?: number;
} = {}): Promise<TGDeparture[]> {
  const data = await tg<any>('/departures', {
    stop, time: opts.time, window_min: opts.window_min, route: opts.route, to: opts.to, limit: opts.limit,
  });
  const liveRoutes = new Set(((data?.live?.buses || []) as any[]).map((b: any) => String(b.route || '')));
  const routes: any[] = data?.timetable?.routes || [];
  return routes.slice(0, opts.limit || 10).map((r: any) => ({
    route: String(r.route || ''),
    time: String(r.first || ''),
    mins: minsUntil(r.first),
    live: liveRoutes.has(String(r.route || '')),
    to: r.towards,
  }));
}

export async function tgPlan(from: string, to: string, opts: {
  time?: string; arrive_by?: boolean; max?: number;
} = {}): Promise<TGPlan> {
  const data = await tg<any>('/plan', { from, to, time: opts.time, arrive_by: opts.arrive_by, max: opts.max });
  const fromName = String(data?.from?.name || from);
  const toName = String(data?.to?.name || to);
  const options: any[] = data?.options || [];
  const norm = (option: any): TGPlanOption => {
    const rawLegs: any[] = option?.legs || [];
    const legs: TGPlanLeg[] = rawLegs.map((l: any, i: number) => {
      if (l.bus) {
        return {
          mode: 'bus' as const,
          from: String(l.board || ''),
          to: String(l.alight || ''),
          route: String(l.bus),
          mins: Math.max(0, minutesBetween(l.board_at, l.arrive_at)),
          depart: l.board_at,
          arrive: l.arrive_at,
        };
      }
      const nextBus = rawLegs.slice(i + 1).find((x: any) => x.bus);
      return { mode: 'walk' as const, from: fromName, to: String(nextBus?.board || toName), mins: Number(l.walk_min || 0) };
    });
    return {
      label: String(option?.label || ''),
      leave: option?.leave,
      arrive: option?.arrive,
      totalMins: Number(option?.total_min || 0),
      buses: rawLegs.filter((l: any) => l.bus).length,
      changes: Number(option?.changes || 0),
      legs,
    };
  };

  const main = options[0] ? norm(options[0]) : null;
  if (!main) {
    return { from: fromName, to: toName, time: data?.time?.leave_after || '', totalMins: 0, legs: [], buses: 0 };
  }
  return {
    from: fromName,
    to: toName,
    time: String(data?.time?.leave_after || ''),
    leave: main.leave,
    arrive: main.arrive,
    totalMins: main.totalMins,
    legs: main.legs,
    buses: main.buses,
    alternatives: options.slice(1).map(norm),
  };
}

/** Look a place up in the TGSRTC stop index so the planner gets an exact name. */
export async function findStop(name: string): Promise<{ name: string; lat: number; lon: number; kind: string } | null> {
  const q = String(name || '').trim();
  if (!q) return null;
  const data = await tg<any>('/stops', { q, limit: 8 });
  const list = [...(data.stops || []), ...(data.places || [])].filter((s: any) => Number.isFinite(Number(s.lat)));
  if (!list.length) return null;
  const exact = list.find((s: any) => String(s.name).toLowerCase() === q.toLowerCase());
  const first = exact || list.find((s: any) => s.kind === 'stop') || list[0];
  return { name: String(first.name), lat: Number(first.lat), lon: Number(first.lon), kind: String(first.kind || '') };
}

/** Place-name suggestions for "did you mean". */
export async function suggestPlaces(name: string, limit = 5): Promise<string[]> {
  const q = String(name || '').trim();
  if (!q) return [];
  const data = await tg<any>('/stops', { q, limit });
  const list = [...(data.stops || []), ...(data.places || [])];
  return Array.from(new Set(list.map((s: any) => String(s.name)))).slice(0, limit);
}

export async function tgRoute(route: string, stop?: string, limitStops?: number): Promise<unknown> {
  return tg('/route', { route, stop: stop || undefined, limit_stops: limitStops });
}

/** "17.338,78.475" → the name of the nearest stop, so the field stays searchable. */
export async function resolvePlace(input: string): Promise<string> {
  const raw = String(input || '').trim();
  const m = /^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/.exec(raw);
  if (!m) return raw;
  const lat = Number(m[1]);
  const lon = Number(m[2]);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return raw;
  try {
    const stops = await tgStops(undefined, lat, lon, 1);
    if (stops[0]?.name) return stops[0].name;
  } catch { /* keep the coordinates */ }
  return raw;
}

/** Minutes between two "HH:MM" clock times (wraps past midnight). */
export function minutesBetween(a?: string, b?: string): number {
  const p = (s?: string) => {
    const m = /^(\d{1,2}):(\d{2})$/.exec(String(s || ''));
    return m ? Number(m[1]) * 60 + Number(m[2]) : NaN;
  };
  const x = p(a);
  const y = p(b);
  if (isNaN(x) || isNaN(y)) return 0;
  return y >= x ? y - x : y + 1440 - x;
}

/** Rough TGSRTC ordinary-city fare from ride time (≈21 km/h average). */
export function estimateBusFare(plan: TGPlan): number {
  const rideMins = plan.legs.filter((l) => l.mode === 'bus').reduce((s, l) => s + l.mins, 0);
  const km = Math.max(1, rideMins * 0.35);
  return Math.max(10, Math.round(10 + 1.1 * Math.max(0, km - 2)));
}

export async function tgBuses(opts: {
  bus?: string; route?: string; lat?: number; lon?: number; radius_m?: number; limit?: number;
} = {}): Promise<TGLiveBus[]> {
  const data = await tg<{ buses?: any[] }>('/buses', {
    bus: opts.bus, route: opts.route, lat: opts.lat, lon: opts.lon,
    radius_m: opts.radius_m, limit: opts.limit,
  });
  return (data.buses || []).map((b: any) => {
    const fix = b.fix_age_s != null ? Number(b.fix_age_s) : undefined;
    return {
      id: String(b.bus || ''),
      reg: String(b.bus || ''),
      lat: Number(b.lat),
      lon: Number(b.lon),
      bearing: b.bearing != null ? Number(b.bearing) : undefined,
      speed: b.speed_kmh != null ? Number(b.speed_kmh) : undefined,
      type: '',
      status: fix == null ? '' : fix <= 120 ? 'live' : fix <= 600 ? 'recent' : 'stale',
      // The feed never publishes a bus's route, but when we filter by route
      // the API only returns buses running that route, so the query labels them.
      route: String(b.route || opts.route || ''),
      fix,
      distance: b.distance_m != null ? Number(b.distance_m) : undefined,
      map: b.map,
    };
  });
}

export async function tgAlerts(opts: {
  city?: string; kind?: string; lat?: number; lon?: number; limit?: number;
} = {}): Promise<TGAlert[]> {
  const data = await tg<any>('/alerts', {
    city: opts.city, kind: opts.kind, lat: opts.lat, lon: opts.lon, limit: opts.limit,
  });
  const list: any[] = Array.isArray(data?.features) ? data.features : Array.isArray(data?.alerts) ? data.alerts : [];
  const plain = (s: unknown) => String(s || '')
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
  return list.map((a: any) => {
    const p = a.properties || a;
    const coords = a.geometry?.coordinates;
    return {
      title: plain(p.place || p.type || 'Service alert') || 'Service alert',
      body: plain(p.text || p.description || ''),
      lat: Array.isArray(coords) ? Number(coords[1]) : p.lat != null ? Number(p.lat) : undefined,
      lon: Array.isArray(coords) ? Number(coords[0]) : p.lon != null ? Number(p.lon) : undefined,
      kind: p.type,
    };
  });
}

export async function tgLiveVehicles(): Promise<TGLiveBus[]> {
  return tgBuses({ lat: TGSRC_CENTER.lat, lon: TGSRC_CENTER.lng, radius_m: 50000, limit: 500 });
}

export async function tgVehicleInfo(): Promise<Record<string, unknown>> {
  return tg<Record<string, unknown>>('/systems');
}

export async function tgFeedHealth(): Promise<unknown> {
  return tg('/systems');
}

export const TGSRC_CENTER = { lat: 17.3850, lng: 78.4867 }; // Hyderabad center
export const TGSRC_BBOX = [78.063, 16.73, 79.157, 17.74];

export function tgMapLink(kind: 'stop' | 'route' | 'bus', id: string): string {
  return `https://maps.reclaim.city/tgsrtc/?${kind === 'stop' ? 'stop=' : kind === 'route' ? 'route=' : 'bus='}${encodeURIComponent(id)}`;
}

export function tgPlanLink(from: string, to: string, time?: string): string {
  const q = `plan=${encodeURIComponent(from + ' to ' + to + (time ? ' at ' + time : ''))}`;
  return `https://maps.reclaim.city/tgsrtc/?${q}`;
}

export function formatMins(m: number): string {
  if (m < 1) return 'now';
  if (m < 60) return m + ' min';
  const h = Math.floor(m / 60);
  const r = m % 60;
  return r === 0 ? h + ' hr' : h + ' hr ' + r + ' min';
}

export function serviceColor(type?: string): string {
  const t = (type || '').toLowerCase();
  if (t.includes('green') || t.includes('electric')) return '#10b981';
  if (t.includes('pushpak')) return '#f59e0b';
  if (t.includes('metro') || t.includes('express')) return '#3b82f6';
  if (t.includes('deluxe') || t.includes('super')) return '#8b5cf6';
  if (t.includes('pallevelugu') || t.includes('city')) return '#ef4444';
  return '#0b6b3a';
}

export function serviceIcon(type?: string): string {
  const t = (type || '').toLowerCase();
  if (t.includes('electric') || t.includes('green')) return 'E';
  if (t.includes('pushpak')) return 'AP';
  if (t.includes('metro') || t.includes('express')) return 'X';
  if (t.includes('deluxe') || t.includes('super')) return 'D';
  if (t.includes('pallevelugu') || t.includes('city')) return 'C';
  return 'B';
}
