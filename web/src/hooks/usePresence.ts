import { useEffect, useState } from 'react';
import { api, getToken, getUser, isConfigured, type PresenceEntry } from '../lib/api';

export const PRESENCE_KEY = 'mp.presenceOn';

const LAST_SEEN_KEY = 'mp.presence.lastSeen';
/** How long a vanished vehicle stays on the map as a dimmed last-seen pin. */
const LAST_SEEN_TTL_MS = 30 * 60 * 1000;

export type SeenEntry = PresenceEntry & { lastSeenAt: number };

function readSeen(): Record<string, SeenEntry> {
  try { return JSON.parse(localStorage.getItem(LAST_SEEN_KEY) || '{}'); } catch { return {}; }
}
function writeSeen(v: Record<string, SeenEntry>) {
  try { localStorage.setItem(LAST_SEEN_KEY, JSON.stringify(v)); } catch { /* private mode */ }
}

/** Live presence is on unless the user turned it off in Settings. */
export function presenceSettingOn(): boolean {
  try { return localStorage.getItem(PRESENCE_KEY) !== '0'; } catch { return true; }
}
export function setPresenceSetting(on: boolean) {
  try { localStorage.setItem(PRESENCE_KEY, on ? '1' : '0'); } catch { /* private mode */ }
}

/**
 * Bitchat-style live presence: broadcast my GPS (throttled) and poll nearby
 * app users when signed in. No-op for guests / when the toggle is off.
 */
export function usePresence(): { entries: PresenceEntry[]; me: PresenceEntry | null } {
  const [entries, setEntries] = useState<PresenceEntry[]>([]);
  const [me, setMe] = useState<PresenceEntry | null>(null);

  useEffect(() => {
    if (!presenceSettingOn() || !isConfigured() || !getToken()) return;
    let alive = true;
    let watchId: number | null = null;
    let lastSave = 0;
    const uid = getUser()?.id || '';
    const save = (lat: number, lng: number) => {
      const now = Date.now();
      if (now - lastSave < 15000) return;
      lastSave = now;
      void api.savePresence({ lat, lng }).then(() => {
        if (alive) setMe((m) => ({ ...(m ?? ({} as PresenceEntry)), userId: uid, name: getUser()?.name || 'You', role: ((m?.role ?? 'passenger') as PresenceEntry['role']), lat, lng, updatedAt: now }));
      }).catch(() => {});
    };
    if ('geolocation' in navigator) {
      watchId = navigator.geolocation.watchPosition(
        (p) => save(p.coords.latitude, p.coords.longitude),
        () => { /* sharing off/unavailable */ },
        { enableHighAccuracy: true, maximumAge: 20000, timeout: 20000 },
      );
    }
    const poll = async () => {
      try {
        const list = await api.listPresence();
        if (!alive) return;
        // Keep the last known position of vehicles that just went offline.
        const now = Date.now();
        const seen = readSeen();
        list.forEach((e) => { if (e.userId !== uid) seen[e.userId] = { ...e, lastSeenAt: now }; });
        for (const k of Object.keys(seen)) { const s = seen[k]; if (s && now - s.lastSeenAt > LAST_SEEN_TTL_MS) delete seen[k]; }
        writeSeen(seen);
        const liveIds = new Set(list.map((e) => e.userId));
        const asleep = Object.values(seen)
          .filter((s) => !liveIds.has(s.userId))
          .map((s) => ({ ...s, stale: true }));
        setEntries([...list, ...asleep] as PresenceEntry[]);
        const mine = list.find((e) => e.userId === uid);
        if (mine) setMe(mine);
      } catch { /* backend without presence yet: maps just show no one */ }
    };
    void poll();
    const t = setInterval(() => void poll(), 12000);
    return () => {
      alive = false;
      if (watchId !== null) navigator.geolocation.clearWatch(watchId);
      clearInterval(t);
    };
  }, []);

  return { entries, me };
}
