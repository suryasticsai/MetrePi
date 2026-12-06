import { NOMINATIM_BASE_URL } from './constants';
import type { Place } from './types';

interface NominatimResult {
  display_name: string;
  lat: string;
  lon: string;
  name?: string;
}

/**
 * Free-text place search via OpenStreetMap Nominatim (no key). Browsers
 * cannot set User-Agent, so we pass `email`-less requests with a clear
 * Referer from the app origin; Nominatim asks apps to be identifiable.
 * Light rate-limiting is the caller's responsibility.
 */
export async function geocode(query: string, signal?: AbortSignal, limit = 5): Promise<Place[]> {
  const q = query.trim();
  if (!q) return [];
  const url = `${NOMINATIM_BASE_URL}/search?format=jsonv2&q=${encodeURIComponent(q)}&limit=${limit}&addressdetails=1`;
  try {
    const res = await fetch(url, { signal, headers: { Accept: 'application/json' } });
    if (!res.ok) return [];
    const data = (await res.json()) as NominatimResult[];
    return data
      .map((r) => ({ label: r.display_name, lat: Number(r.lat), lng: Number(r.lon) }))
      .filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng));
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw err;
    return [];
  }
}

export async function reverseGeocode(lat: number, lng: number, signal?: AbortSignal): Promise<string> {
  const url = `${NOMINATIM_BASE_URL}/reverse?format=jsonv2&lat=${lat}&lon=${lng}`;
  try {
    const res = await fetch(url, { signal, headers: { Accept: 'application/json' } });
    if (!res.ok) return `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
    const data = (await res.json()) as { display_name?: string };
    return data.display_name ?? `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
  } catch {
    return `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
  }
}

/** Current device location as a Place. Rejects if denied/unavailable. */
export function currentLocation(signal?: AbortSignal): Promise<{ lat: number; lng: number; accuracy?: number }> {
  return new Promise((resolve, reject) => {
    if (!('geolocation' in navigator)) {
      reject(new Error('Geolocation not available'));
      return;
    }
    const onAbort = () => reject(new Error('Aborted'));
    signal?.addEventListener('abort', onAbort, { once: true });
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        signal?.removeEventListener('abort', onAbort);
        resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: pos.coords.accuracy });
      },
      (err) => {
        signal?.removeEventListener('abort', onAbort);
        reject(err);
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 5000 },
    );
  });
}
