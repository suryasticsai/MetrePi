/* Bus-to-Auto Handoff: watch a bus, then get an auto waiting where you get off. */

export interface Handoff {
  id: string;
  busRoute: string;
  alight: string;
  finalTo: string;
  stopLat?: number;
  stopLon?: number;
  radiusM: number;
  createdAt: number;
  notified?: boolean;
  done?: boolean;
}

const KEY = 'mp.handoffs.v1';

const mem = new Map<string, string>();
function kvGet(k: string): string | null {
  try { return globalThis.localStorage?.getItem(k) ?? mem.get(k) ?? null; } catch { return mem.get(k) ?? null; }
}
function kvSet(k: string, v: string) {
  mem.set(k, v);
  try { globalThis.localStorage?.setItem(k, v); } catch { /* blocked */ }
}

export function loadHandoffs(): Handoff[] {
  try {
    const list = JSON.parse(kvGet(KEY) || '[]') as Handoff[];
    return Array.isArray(list) ? list.filter((h) => h && h.alight) : [];
  } catch { return []; }
}

function save(list: Handoff[]) { kvSet(KEY, JSON.stringify(list.slice(-20))); }

export function addHandoff(h: Omit<Handoff, 'id' | 'createdAt'>): Handoff {
  const item: Handoff = { ...h, id: `ho-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`, createdAt: Date.now() };
  save([...loadHandoffs(), item]);
  return item;
}

export function updateHandoff(id: string, patch: Partial<Handoff>) {
  save(loadHandoffs().map((h) => (h.id === id ? { ...h, ...patch } : h)));
}

export function removeHandoff(id: string) {
  save(loadHandoffs().filter((h) => h.id !== id));
}
