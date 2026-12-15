/* ------------------------------------------------------------------
 * TGSRTC (Hyderabad/Telangana) bus client.
 * Calls https://api.reclaim.city/transit/v1 directly (read-only, open
 * CORS, no key, 120 req/min per IP). Credit: reclaim.city.
 * ------------------------------------------------------------------ */

const TG_REST = 'https://api.reclaim.city/transit/v1';

async function tg<T = any>(path: string, params: Record<string, unknown> = {}): Promise<T> {
  const q = new URLSearchParams({ system: 'tgsrtc' });
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '') q.set(k, String(v));
  });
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
  return json as T;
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

export interface TGPlan {
  from: string;
  to: string;
  time: string;
  totalMins: number;
  legs: TGPlanLeg[];
  buses: number;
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
  const option = (data?.options || [])[0];
  const fromName = String(data?.from?.name || from);
  const toName = String(data?.to?.name || to);
  if (!option) {
    return { from: fromName, to: toName, time: data?.time?.leave_after || '', totalMins: 0, legs: [], buses: 0 };
  }
  const rawLegs: any[] = option.legs || [];
  const legs: TGPlanLeg[] = rawLegs.map((l: any, i: number) => {
    if (l.bus) {
      return {
        mode: 'bus' as const,
        from: String(l.board || ''),
        to: String(l.alight || ''),
        route: String(l.bus),
        mins: Math.max(0, minsBetween(l.board_at, l.arrive_at)),
        depart: l.board_at,
        arrive: l.arrive_at,
      };
    }
    const nextBus = rawLegs.slice(i + 1).find((x: any) => x.bus);
    return {
      mode: 'walk' as const,
      from: fromName,
      to: String(nextBus?.board || toName),
      mins: Number(l.walk_min || 0),
    };
  });
  return {
    from: fromName,
    to: toName,
    time: String(data?.time?.leave_after || ''),
    totalMins: Number(option.total_min || 0),
    legs,
    buses: rawLegs.filter((l: any) => l.bus).length,
  };
}

function minsBetween(a?: string, b?: string): number {
  const p = (s?: string) => {
    const m = /^(\d{1,2}):(\d{2})$/.exec(String(s || ''));
    return m ? Number(m[1]) * 60 + Number(m[2]) : NaN;
  };
  const x = p(a);
  const y = p(b);
  if (isNaN(x) || isNaN(y)) return 0;
  return y >= x ? y - x : y + 1440 - x;
}

export async function tgRoute(route: string, stop?: string, limitStops?: number): Promise<unknown> {
  return tg('/route', { route, stop: stop || undefined, limit_stops: limitStops });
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
  const list: any[] = Array.isArray(data?.alerts) ? data.alerts : Array.isArray(data) ? data : [];
  return list.map((a: any) => ({
    title: String(a.title || 'Service alert'),
    body: String(a.body || a.description || ''),
    lat: a.lat != null ? Number(a.lat) : undefined,
    lon: a.lon != null ? Number(a.lon) : undefined,
    kind: a.kind,
  }));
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
