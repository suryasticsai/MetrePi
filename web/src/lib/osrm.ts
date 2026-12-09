import { OSRM_BASE_URL } from './constants';
import { fallbackRoadDistanceKm, haversineKm, isValidLatLng } from './geo';
import type { LatLng } from './types';

export interface RouteResult {
  /** Road distance in km. */
  distanceKm: number;
  /** Route duration in seconds. */
  durationSec?: number;
  /** GeoJSON LineString coordinates [lng, lat][]. */
  geometry?: number[][];
  /** 'osrm' = real routed distance; 'straight-line' = haversine fallback. */
  source: 'osrm' | 'straight-line';
}

/**
 * Road distance + route via the public OSRM demo server (free, no key).
 * Because github.io has no backend, distance is computed in the browser
 * against a third-party routing service rather than a MetrePi server — see
 * README note. Falls back to straight-line × 1.3 if OSRM is unreachable.
 */
export async function getRoute(from: LatLng, to: LatLng, signal?: AbortSignal): Promise<RouteResult> {
  if (!isValidLatLng(from) || !isValidLatLng(to)) {
    return { distanceKm: 0, source: 'straight-line' };
  }
  const coords = `${from.lng},${from.lat};${to.lng},${to.lat}`;
  const url = `${OSRM_BASE_URL}/route/v1/driving/${coords}?overview=full&geometries=geojson&alternatives=true`;
  try {
    const res = await fetch(url, { signal, headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error(`OSRM ${res.status}`);
    const data = (await res.json()) as OsrmResponse;
    // prefer the shortest route by distance for a fair per-km price
    const route = (data.routes || []).slice().sort((a, b) => a.distance - b.distance)[0];
    if (!route || typeof route.distance !== 'number') throw new Error('OSRM no route');
    return {
      distanceKm: route.distance / 1000,
      durationSec: typeof route.duration === 'number' ? route.duration : undefined,
      geometry: route.geometry?.coordinates,
      source: 'osrm',
    };
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw err;
    return { distanceKm: fallbackRoadDistanceKm(from, to), source: 'straight-line' };
  }
}

interface OsrmResponse {
  code?: string;
  routes?: Array<{
    distance: number;
    duration?: number;
    geometry?: { type: string; coordinates: number[][] };
  }>;
}

/** Straight-line distance in km (no routing). */
export function straightLineKm(from: LatLng, to: LatLng): number {
  return haversineKm(from, to);
}
