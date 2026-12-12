import { OSRM_BASE_URL } from './constants';
import { fallbackRoadDistanceKm, haversineKm, isValidLatLng } from './geo';
import type { LatLng } from './types';

export interface RouteOption {
  distanceKm: number;
  durationSec?: number;
  geometry?: number[][];
  /** OSRM summary (main roads on this route), when available. */
  label?: string;
}

export interface RouteResult {
  /** Road distance in km (shortest route). */
  distanceKm: number;
  /** Route duration in seconds. */
  durationSec?: number;
  /** GeoJSON LineString coordinates [lng, lat][]. */
  geometry?: number[][];
  /** 'osrm' = real routed distance; 'straight-line' = haversine fallback. */
  source: 'osrm' | 'straight-line';
  /** Alternative routes (excluding the shortest, which is the main result). */
  alternatives?: RouteOption[];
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
    const routes = (data.routes || []).slice().sort((a, b) => a.distance - b.distance);
    const route = routes[0];
    if (!route || typeof route.distance !== 'number') throw new Error('OSRM no route');
    const toOption = (r: NonNullable<OsrmResponse['routes']>[number]): RouteOption => ({
      distanceKm: r.distance / 1000,
      durationSec: typeof r.duration === 'number' ? r.duration : undefined,
      geometry: r.geometry?.coordinates,
      label: (r as { summary?: string }).summary || undefined,
    });
    const alternatives = routes.slice(1, 3).filter((r) => typeof r.distance === 'number').map(toOption);
    return {
      ...toOption(route),
      source: 'osrm',
      ...(alternatives.length ? { alternatives } : {}),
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
