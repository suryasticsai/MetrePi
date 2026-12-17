/* Bus arrival reminders: "tell me when this bus is within X of me".
 * Stored on this device and checked against the live bus list. */

import { distanceM } from './busMap';

export interface BusReminder {
  id: string;
  reg?: string;
  route?: string;
  lat: number;
  lon: number;
  radiusM: number;
  note: string;
  createdAt: number;
  done?: boolean;
}

export interface ReminderHit {
  reminder: BusReminder;
  reg: string;
  distance: number;
}

const KEY = 'mp.busReminders.v1';

const mem = new Map<string, string>();
function kvGet(k: string): string | null {
  try { return globalThis.localStorage?.getItem(k) ?? mem.get(k) ?? null; } catch { return mem.get(k) ?? null; }
}
function kvSet(k: string, v: string) {
  mem.set(k, v);
  try { globalThis.localStorage?.setItem(k, v); } catch { /* blocked */ }
}

export function loadReminders(): BusReminder[] {
  try {
    const list = JSON.parse(kvGet(KEY) || '[]') as BusReminder[];
    return Array.isArray(list) ? list.filter((r) => r && Number.isFinite(r.lat) && Number.isFinite(r.lon)) : [];
  } catch { return []; }
}

function save(list: BusReminder[]) {
  kvSet(KEY, JSON.stringify(list.slice(-40)));
}

export function addReminder(r: Omit<BusReminder, 'id' | 'createdAt' | 'done'>): BusReminder {
  const item: BusReminder = { ...r, id: `rem-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`, createdAt: Date.now() };
  save([...loadReminders(), item]);
  return item;
}

export function removeReminder(id: string) {
  save(loadReminders().filter((r) => r.id !== id));
}

export function markReminderDone(id: string) {
  save(loadReminders().map((r) => (r.id === id ? { ...r, done: true } : r)));
}

/** Reminders whose bus is now inside the radius. Pure, so it is easy to test. */
export function dueReminders(
  reminders: BusReminder[],
  buses: Array<{ reg: string; lat: number; lon: number; route?: string }>,
): ReminderHit[] {
  const hits: ReminderHit[] = [];
  for (const r of reminders) {
    if (r.done) continue;
    for (const b of buses) {
      if (r.reg && b.reg !== r.reg) continue;
      if (!r.reg && r.route && b.route !== r.route) continue;
      const d = distanceM({ lat: r.lat, lon: r.lon }, { lat: b.lat, lon: b.lon });
      if (d <= r.radiusM) {
        hits.push({ reminder: r, reg: b.reg, distance: d });
        break;
      }
    }
  }
  return hits;
}
