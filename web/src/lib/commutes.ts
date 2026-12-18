/* Saved commutes ("my commute") and their arena: best time, history, weekly wrapped. */

export interface CommuteRun { ts: number; mins: number }

export interface Commute {
  id: string;
  name: string;
  from: string;
  to: string;
  vias: string[];
  createdAt: number;
  bestMins?: number;
  lastMins?: number;
  runs?: number;
  history?: CommuteRun[];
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

function save(list: Commute[]) { kvSet(KEY, JSON.stringify(list.slice(0, 20))); }

export function saveCommute(c: { name?: string; from: string; to: string; vias?: string[] }): Commute {
  const item: Commute = {
    id: `cm-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
    name: (c.name || `${c.from} → ${c.to}`).slice(0, 40),
    from: c.from,
    to: c.to,
    vias: (c.vias || []).filter(Boolean),
    createdAt: Date.now(),
  };
  save([item, ...loadCommutes()]);
  return item;
}

export function removeCommute(id: string) {
  save(loadCommutes().filter((c) => c.id !== id));
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

/** The saved commute matching this from/to pair, if any. */
export function matchCommute(from: string, to: string, list: Commute[] = loadCommutes()): Commute | undefined {
  const a = norm(from);
  const b = norm(to);
  return list.find((c) => norm(c.from) === a && norm(c.to) === b)
    || list.find((c) => (norm(c.from).startsWith(a.slice(0, 5)) || a.startsWith(norm(c.from).slice(0, 5))) && norm(c.to) === b);
}

export interface RunResult {
  commute: Commute;
  delta: number;       // minutes better (negative) or worse (positive) than the best
  isBest: boolean;
  isFirst: boolean;
}

/** Record a completed plan time against a commute and return how it compares. */
export function recordCommuteResult(id: string, mins: number): RunResult | null {
  const list = loadCommutes();
  const i = list.findIndex((c) => c.id === id);
  const c = list[i];
  if (!c) return null;
  const isFirst = !c.bestMins;
  const prevBest = c.bestMins ?? mins;
  const isBest = mins < prevBest;
  const delta = isFirst ? 0 : mins - prevBest;
  const updated: Commute = {
    ...c,
    bestMins: isBest ? mins : prevBest,
    lastMins: mins,
    runs: (c.runs || 0) + 1,
    history: [...(c.history || []), { ts: Date.now(), mins }].slice(-50),
  };
  list[i] = updated;
  save(list);
  return { commute: updated, delta, isBest, isFirst };
}

/** This week's arena stats for one commute. */
export function weekStats(c: Commute, now = Date.now()): { runs: number; totalMins: number; bestMins?: number } {
  const start = now - ((now - new Date(now).setHours(0, 0, 0, 0)) % (7 * 86400000));
  const week = (c.history || []).filter((h) => h.ts >= start);
  return {
    runs: week.length,
    totalMins: week.reduce((s, h) => s + h.mins, 0),
    bestMins: week.length ? Math.min(...week.map((h) => h.mins)) : undefined,
  };
}
