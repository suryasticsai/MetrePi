import type { Place } from './types';

/** Short, human address: first two segments only ("MG Road, Falaknuma"). */
export function shortenAddress(raw: string): string {
  const parts = String(raw || '').split(',').map((s) => s.trim()).filter(Boolean);
  if (parts.length <= 2) return parts.join(', ');
  return parts.slice(0, 2).join(', ');
}

export async function reverseGeocode(lat: number, lng: number): Promise<string> {
  try {
    const res = await fetch(
      `${import.meta.env.VITE_NOMINATIM_BASE_URL ?? 'https://nominatim.openstreetmap.org'}/reverse?format=jsonv2&lat=${lat}&lon=${lng}`,
    );
    const j = await res.json();
    if (j && j.display_name) return shortenAddress(j.display_name);
  } catch {}
  return `${lat.toFixed(4)}, ${lng.toFixed(4)}`;
}

export async function searchPlaces(q: string): Promise<Array<{ lat: number; lng: number; label: string }>> {
  if (!q || q.trim().length < 3) return [];
  try {
    const res = await fetch(
      `${import.meta.env.VITE_NOMINATIM_BASE_URL ?? 'https://nominatim.openstreetmap.org'}/search?format=jsonv2&limit=5&q=${encodeURIComponent(q)}`,
    );
    const rows = await res.json();
    return rows.map((r: any) => ({
      lat: Number(r.lat),
      lng: Number(r.lon),
      label: shortenAddress(r.display_name),
    }));
  } catch {
    return [];
  }
}

export async function geocode(q: string, signal?: AbortSignal): Promise<Place[]> {
  if (!q || q.trim().length < 3) return [];
  const res = await fetch(
    `${import.meta.env.VITE_NOMINATIM_BASE_URL ?? 'https://nominatim.openstreetmap.org'}/search?format=jsonv2&limit=5&q=${encodeURIComponent(q)}`,
    { signal },
  );
  const rows = await res.json();
  return rows.map((r: any) => ({ lat: Number(r.lat), lng: Number(r.lon), label: shortenAddress(r.display_name) }));
}

export function currentLocation(): Promise<{ lat: number; lng: number }> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) { reject(new Error('Geolocation unavailable')); return; }
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude }),
      (e) => reject(new Error(e.message)),
      { enableHighAccuracy: true, timeout: 10000 },
    );
  });
}
