/* Saved commutes ("my commute"): named from/to/via pairs on this device. */

export interface Commute {
  id: string;
  name: string;
  from: string;
  to: string;
  vias: string[];
  createdAt: number;
}

const KEY = 'mp.commutes.v1';

const mem = new Map<string, string>();
function kvGet(k: string): string | null {
  try { return globalThis.localStorage?.getItem(k) ?? mem.get(k) ?? null; } catch { return mem.get(k) ?? null; }
}
function kvSet(k: string, v: string) {
  mem.set(k, v);
  try { globalThis.localStorage?.setItem(k, v); } catch { /* blocked */ }
}

export function loadCommutes(): Commute[] {
  try {
    const list = JSON.parse(kvGet(KEY) || '[]') as Commute[];
    return Array.isArray(list) ? list.filter((c) => c && c.from && c.to) : [];
  } catch { return []; }
}

export function saveCommute(c: { name?: string; from: string; to: string; vias?: string[] }): Commute {
  const item: Commute = {
    id: `cm-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
    name: (c.name || `${c.from} → ${c.to}`).slice(0, 40),
    from: c.from,
    to: c.to,
    vias: (c.vias || []).filter(Boolean),
    createdAt: Date.now(),
  };
  kvSet(KEY, JSON.stringify([item, ...loadCommutes()].slice(0, 20)));
  return item;
}

export function removeCommute(id: string) {
  kvSet(KEY, JSON.stringify(loadCommutes().filter((c) => c.id !== id)));
}
