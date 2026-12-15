/** TGSRC (Hyderabad/Telangana) bus client — proxies through MetrePi backend.
 *  Backend calls https://api.reclaim.city/transit/v1 (read-only, open CORS,
 *  no key, 120 req/min per IP). Credit: reclaim.city.
 */

async function tg<T = unknown>(action: string, params: Record<string, unknown> = {}): Promise<T> {
  const q = new URLSearchParams({ action });
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '') q.set(k, String(v));
  });
  const res = await fetch(window.location.origin + window.location.pathname + '?' + q.toString(), {
    method: 'GET',
    headers: { 'Accept': 'application/json' },
  });
  if (!res.ok) throw new Error('TGSRC backend: ' + res.status);
  const json = await res.json();
  if (json.ok === false) throw new Error(json.error || 'TGSRC backend error');
  return json.data as T;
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
}

export interface TGAlert {
  title: string;
  body: string;
  lat?: number;
  lon?: number;
  kind?: string;
}

export async function tgStops(q?: string, lat?: number, lon?: number, limit = 20): Promise<TGStop[]> {
  const data = await tg<TGStop[]>('tgsrtc_stops', { q, lat, lon, limit });
  return data.map((s) => ({
    id: s.id,
    name: s.name,
    lat: Number(s.lat),
    lon: Number(s.lon),
    routes: Array.isArray(s.routes) ? s.routes : [],
    map: s.map,
  }));
}

export async function tgDepartures(stop: string, opts: {
  time?: string; window_min?: number; route?: string; to?: string; limit?: number;
} = {}): Promise<TGDeparture[]> {
  const data = await tg<TGDeparture[]>('tgsrtc_departures', {
    stop, time: opts.time, window_min: opts.window_min, route: opts.route, to: opts.to, limit: opts.limit,
  });
  return data.map((d) => ({
    route: d.route,
    time: d.time,
    mins: Number(d.mins || 0),
    live: d.live,
    vehicle: d.vehicle,
    to: d.to,
  }));
}

export async function tgPlan(from: string, to: string, opts: {
  time?: string; arrive_by?: boolean; max?: number;
} = {}): Promise<TGPlan> {
  const data = await tg<TGPlan>('tgsrtc_plan', { from, to, time: opts.time, arrive_by: opts.arrive_by, max: opts.max });
  return {
    from: data.from,
    to: data.to,
    time: data.time,
    totalMins: Number(data.totalMins || 0),
    legs: (data.legs || []).map((l: TGPlanLeg) => ({
      mode: l.mode,
      from: l.from,
      to: l.to,
      route: l.route,
      mins: Number(l.mins || 0),
      depart: l.depart,
      arrive: l.arrive,
    })),
    buses: Number(data.buses || 0),
  };
}

export async function tgRoute(route: string, stop?: string, limitStops?: number): Promise<unknown> {
  return tg('tgsrtc_route', { route, stop: stop || undefined, limit_stops: limitStops });
}

export async function tgBuses(opts: {
  bus?: string; route?: string; lat?: number; lon?: number; radius_m?: number; limit?: number;
} = {}): Promise<TGLiveBus[]> {
  const data = await tg<TGLiveBus[]>('tgsrtc_buses', {
    bus: opts.bus, route: opts.route, lat: opts.lat, lon: opts.lon,
    radius_m: opts.radius_m, limit: opts.limit,
  });
  return data.map((b) => ({
    id: b.id,
    reg: b.reg,
    lat: Number(b.lat),
    lon: Number(b.lon),
    bearing: b.bearing ? Number(b.bearing) : undefined,
    speed: b.speed ? Number(b.speed) : undefined,
    type: b.type,
    status: b.status,
    route: b.route,
    fix: b.fix ? Number(b.fix) : undefined,
  }));
}

export async function tgAlerts(opts: {
  city?: string; kind?: string; lat?: number; lon?: number; limit?: number;
} = {}): Promise<TGAlert[]> {
  const data = await tg<TGAlert[]>('tgsrtc_alerts', {
    city: opts.city, kind: opts.kind, lat: opts.lat, lon: opts.lon, limit: opts.limit,
  });
  return data.map((a) => ({
    title: a.title,
    body: a.body,
    lat: a.lat ? Number(a.lat) : undefined,
    lon: a.lon ? Number(a.lon) : undefined,
    kind: a.kind,
  }));
}

export async function tgLiveVehicles(): Promise<TGLiveBus[]> {
  const data = await tg<{ cols: string[]; buses: any[] }>('tgsrtc_live_vehicles');
  const cols: string[] = data.cols || [];
  const rows: any[][] = data.buses || [];
  return rows.map((r) => {
    const o: Record<string, unknown> = {};
    cols.forEach((c, i) => { o[c] = r[i]; });
    return {
      id: String(o.id || ''),
      reg: String(o.veh || ''),
      lat: Number(o.lat) || 0,
      lon: Number(o.lon) || 0,
      bearing: o.brg ? Number(o.brg) : undefined,
      speed: o.spd ? Number(o.spd) : undefined,
      type: String(o.type || ''),
      status: String(o.st || ''),
      route: String(o.route_no || ''),
      fix: o.t ? Number(o.t) : undefined,
    };
  });
}

export async function tgVehicleInfo(): Promise<Record<string, unknown>> {
  return tg<Record<string, unknown>>('tgsrtc_vehicle_info');
}

export async function tgFeedHealth(): Promise<unknown> {
  return tg('tgsrtc_feed_health');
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
  return '#6b7280';
}

export function serviceIcon(type?: string): string {
  const t = (type || '').toLowerCase();
  if (t.includes('electric') || t.includes('green')) return '⚡';
  if (t.includes('pushpak')) return '✈️';
  if (t.includes('metro') || t.includes('express')) return '🚌';
  if (t.includes('deluxe') || t.includes('super')) return '🚎';
  if (t.includes('pallevelugu') || t.includes('city')) return '🛺';
  return '🚌';
}
