import { useEffect, useState } from 'react';
import { api, getToken, getUser, isConfigured, type PresenceEntry } from '../lib/api';

export const PRESENCE_KEY = 'mp.presenceOn';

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
        setEntries(list);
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
