/* RailRadar Indian Railways client.
 * The API key is injected at deploy time into config.js as
 * window.MP_RAILRADAR_KEY (GitHub Actions secret) — never typed in source. */

declare global { interface Window { MP_RAILRADAR_KEY?: string } }

const BASE = 'https://api.railradar.in/v1';

export interface RRStation {
  code: string;
  name: string;
  city?: string | null;
  lat?: number;
  lng?: number;
  popularity?: number;
}

export interface RRLiveLocation {
  stationCode?: string;
  stationName?: string;
  status?: string;
  distanceFromOriginKm?: number;
  speedKmh?: number;
  bearingDegrees?: number;
  segmentProgress?: number;
  delayMinutes?: number;
  lat?: number;
  lng?: number;
}

export interface RRLiveTrain {
  trainNumber: string;
  trainName: string;
  status?: string;
  isLive?: boolean;
  delayMinutes?: number;
  lastUpdatedAt?: string;
  currentLocation?: RRLiveLocation;
  previousHalt?: { stationCode?: string; stationName?: string; distance?: number };
  nextHalt?: { stationCode?: string; stationName?: string; distance?: number };
  train?: {
    type?: string;
    category?: string;
    source?: RRStation;
    destination?: RRStation;
    runDays?: string[];
    distance?: number;
    duration?: number;
    avgSpeed?: number;
  };
  geometry?: { coordinates?: number[][] };
  route?: any[];
  exceptions?: any[];
}

export interface RRBoardTrain {
  train: { number: string; name: string; type?: string; source?: string; destination?: string };
  stop: { arrival?: string | null; departure?: string | null; platform?: string; isHalt?: boolean; distance?: number };
  live: { type?: string; delayMinutes?: number; expectedArrivalTime?: string; expectedDepartureTime?: string };
}

export interface RRBoard {
  station: RRStation;
  window: { from?: string; to?: string };
  count: number;
  trains: RRBoardTrain[];
}

export function railKey(): string {
  return (window.MP_RAILRADAR_KEY || '').trim();
}

export function isRailConfigured(): boolean {
  return !!railKey();
}

async function rr<T>(path: string, params: Record<string, unknown> = {}): Promise<T> {
  const key = railKey();
  if (!key) throw new Error('RailRadar key is not configured in this build.');
  const q = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '') q.set(k, String(v));
  });
  const url = BASE + path + (q.toString() ? '?' + q.toString() : '');
  let res: Response;
  try {
    res = await fetch(url, { headers: { Authorization: `Bearer ${key}`, Accept: 'application/json' } });
  } catch {
    throw new Error('Could not reach the live train service.');
  }
  let body: any;
  try { body = await res.json(); } catch { throw new Error('Train service returned an invalid response.'); }
  if (!res.ok || body?.success === false) {
    const code = body?.error?.code || '';
    if (code === 'UNAUTHORIZED' || code === 'FORBIDDEN') throw new Error('RailRadar key is invalid or inactive.');
    if (code === 'TOO_MANY_REQUESTS') throw new Error('Train API limit reached — try again shortly.');
    if (code === 'TRAIN_NOT_FOUND' || code === 'STATION_NOT_FOUND') throw new Error(body?.error?.message || 'Not found.');
    if (code === 'TRAIN_NOT_RUNNING') throw new Error('This train does not run today.');
    throw new Error(body?.error?.message || `Train service error (${res.status}).`);
  }
  return body.data as T;
}

export const getLiveTrain = (number: string, opts: { geometry?: boolean; authoritative?: boolean } = {}) =>
  rr<RRLiveTrain>(`/trains/${encodeURIComponent(number.trim())}/live`, {
    geometry: opts.geometry ? 'true' : undefined,
    format: opts.geometry ? 'coordinates' : undefined,
  });

export const getStationBoard = (code: string, hours: 2 | 4 | 6 | 8 = 4) =>
  rr<RRBoard>(`/stations/${encodeURIComponent(code.trim().toUpperCase())}/live`, { hours: String(hours) });

export const searchStations = (q: string) => rr<RRStation[]>('/lookup/search/stations', { q });

export const searchTrains = (q: string) => rr<any>('/lookup/search/trains', { q });

export const getTrainRoute = (number: string) => rr<any>(`/trains/${encodeURIComponent(number.trim())}/route`);

/** interpolate a live train's position along its route geometry using segmentProgress. */
export function trainPosition(d: RRLiveTrain): { lat: number; lng: number } | null {
  const coords = d.geometry?.coordinates;
  if (!coords || coords.length < 2) return null;
  const prog = Math.max(0, Math.min(1, d.currentLocation?.segmentProgress ?? 0.5));
  const idx = Math.min(coords.length - 2, Math.floor(prog * (coords.length - 1)));
  const a = coords[idx];
  const b = coords[idx + 1];
  if (!a || !b) return null;
  return { lat: (Number(a[0]) + Number(b[0])) / 2, lng: (Number(a[1]) + Number(b[1])) / 2 };
}
