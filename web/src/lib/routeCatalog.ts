/* Route-number catalogue for type-ahead: collected from TGSRTC stops,
 * planned journeys and routes you track, cached on the device. */

const KEY = 'mp.routeCatalog.v1';

const mem = new Map<string, string>();
function kvGet(k: string): string | null {
  try { return globalThis.localStorage?.getItem(k) ?? mem.get(k) ?? null; } catch { return mem.get(k) ?? null; }
}
function kvSet(k: string, v: string) {
  mem.set(k, v);
  try { globalThis.localStorage?.setItem(k, v); } catch { /* blocked */ }
}

const clean = (r: string) => String(r || '').trim().toUpperCase().replace(/\s+/g, '').slice(0, 12);

export function loadRouteCatalog(): string[] {
  try {
    const list = JSON.parse(kvGet(KEY) || '[]') as string[];
    return Array.isArray(list) ? list.map(clean).filter(Boolean) : [];
  } catch { return []; }
}

/** Natural route order: 8 before 8A before 10 before 216. */
export function sortRoutes(list: string[]): string[] {
  return [...new Set(list)].sort((a, b) => {
    const na = parseInt(a, 10);
    const nb = parseInt(b, 10);
    if (Number.isFinite(na) && Number.isFinite(nb) && na !== nb) return na - nb;
    if (Number.isFinite(na) && !Number.isFinite(nb)) return -1;
    if (!Number.isFinite(na) && Number.isFinite(nb)) return 1;
    return a.localeCompare(b);
  });
}

/** Add routes and return the merged catalogue. */
export function addRoutes(routes: string[]): string[] {
  const merged = sortRoutes([...loadRouteCatalog(), ...routes.map(clean).filter(Boolean)]).slice(0, 600);
  kvSet(KEY, JSON.stringify(merged));
  return merged;
}

/** Prefix matches for the dropdown: typing "8" shows 8, 8A, 8B, 80… */
export function suggestRoutes(prefix: string, catalog: string[] = loadRouteCatalog(), limit = 8): string[] {
  const p = clean(prefix);
  if (!p) return [];
  const starts = catalog.filter((r) => r.startsWith(p));
  const contains = catalog.filter((r) => !r.startsWith(p) && r.includes(p));
  return sortRoutes([...starts, ...contains]).slice(0, limit);
}
