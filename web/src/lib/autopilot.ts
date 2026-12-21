/* AI Commute Autopilot: remembers a commute and works out when to leave to
 * arrive on time. Stored per commute on this device. */

export interface AutopilotPref {
  on: boolean;
  arriveBy: string;
}

const KEY = 'mp.autopilot.v1';

const mem = new Map<string, string>();
function kvGet(k: string): string | null {
  try { return globalThis.localStorage?.getItem(k) ?? mem.get(k) ?? null; } catch { return mem.get(k) ?? null; }
}
function kvSet(k: string, v: string) {
  mem.set(k, v);
  try { globalThis.localStorage?.setItem(k, v); } catch { /* blocked */ }
}

export function loadAutopilot(): Record<string, AutopilotPref> {
  try {
    const all = JSON.parse(kvGet(KEY) || '{}') as Record<string, AutopilotPref>;
    return all && typeof all === 'object' ? all : {};
  } catch { return {}; }
}

export function setAutopilot(commuteId: string, pref: AutopilotPref): Record<string, AutopilotPref> {
  const all = loadAutopilot();
  if (pref.on) all[commuteId] = pref;
  else delete all[commuteId];
  kvSet(KEY, JSON.stringify(all));
  return all;
}

/** First enabled autopilot, as [commuteId, pref]. */
export function activeAutopilot(all: Record<string, AutopilotPref> = loadAutopilot()): [string, AutopilotPref] | null {
  const found = Object.entries(all).find(([, p]) => p.on);
  return found ?? null;
}

/** "09:30" minus 34 minutes → "08:56". */
export function leaveBy(arriveBy: string, totalMins: number): string {
  const m = /^(\d{1,2}):(\d{2})$/.exec(arriveBy || '');
  if (!m) return '';
  const t = (Number(m[1]) * 60 + Number(m[2]) - totalMins + 2880) % 1440;
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
}
