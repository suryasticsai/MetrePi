import type { DriverProfile, FareConfig, Trip, TripInvite } from './types';
import type { ChatMessage } from './chat';

export const storage = {
  getTrip: (): Trip | null => {
    try {
      const raw = localStorage.getItem('metrepi.trip');
      return raw ? (JSON.parse(raw) as Trip) : null;
    } catch {
      return null;
    }
  },
  setTrip: (t: Trip | null): void => {
    if (t) localStorage.setItem('metrepi.trip', JSON.stringify(t));
    else localStorage.removeItem('metrepi.trip');
  },
  getDriver: (): DriverProfile | null => {
    try {
      const raw = localStorage.getItem('metrepi.driver');
      return raw ? (JSON.parse(raw) as DriverProfile) : null;
    } catch {
      return null;
    }
  },
  setDriver: (d: DriverProfile | null): void => {
    if (d) localStorage.setItem('metrepi.driver', JSON.stringify(d));
    else localStorage.removeItem('metrepi.driver');
  },
  getPassengerName: (): string => {
    try {
      const raw = localStorage.getItem('metrepi.passengerName');
      return raw ? JSON.parse(raw) : '';
    } catch {
      return '';
    }
  },
  setPassengerName: (n: string): void => {
    localStorage.setItem('metrepi.passengerName', JSON.stringify(n));
  },
  getEmergencyContact: (): string => {
    try {
      const raw = localStorage.getItem('metrepi.emergencyContact');
      return raw ? JSON.parse(raw) : '';
    } catch {
      return '';
    }
  },
  setEmergencyContact: (n: string): void => {
    localStorage.setItem('metrepi.emergencyContact', JSON.stringify(n));
  },
  getHistory: (): Trip[] => {
    try {
      const raw = localStorage.getItem('metrepi.history');
      return raw ? (JSON.parse(raw) as Trip[]) : [];
    } catch {
      return [];
    }
  },
  pushHistory: (t: Trip): void => {
    const hist = storage.getHistory();
    storage.setHistory([t, ...hist].slice(0, 50));
  },
  setHistory: (h: Trip[]): void => {
    localStorage.setItem('metrepi.history', JSON.stringify(h));
  },
  // Driver-side ride persistence (reopen browser → same negotiation/trip screen)
  getDriverTrip: (): Trip | null => {
    try {
      const raw = localStorage.getItem('metrepi.driverTrip');
      return raw ? (JSON.parse(raw) as Trip) : null;
    } catch { return null; }
  },
  setDriverTrip: (t: Trip | null): void => {
    if (t) localStorage.setItem('metrepi.driverTrip', JSON.stringify(t));
    else localStorage.removeItem('metrepi.driverTrip');
  },
  getDriverInvite: (): TripInvite | null => {
    try {
      const raw = localStorage.getItem('metrepi.driverInvite');
      return raw ? (JSON.parse(raw) as TripInvite) : null;
    } catch { return null; }
  },
  setDriverInvite: (inv: TripInvite | null): void => {
    if (inv) localStorage.setItem('metrepi.driverInvite', JSON.stringify(inv));
    else localStorage.removeItem('metrepi.driverInvite');
  },
  // Chat threads survive a browser close/reopen (per trip id).
  getChat: (tripId: string): ChatMessage[] => {
    try {
      const raw = localStorage.getItem(`metrepi.chat.${tripId}`);
      const parsed = raw ? (JSON.parse(raw) as ChatMessage[]) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch { return []; }
  },
  setChat: (tripId: string, msgs: ChatMessage[]): void => {
    try { localStorage.setItem(`metrepi.chat.${tripId}`, JSON.stringify(msgs.slice(-100))); } catch { /* quota */ }
  },
  clearChat: (tripId: string): void => {
    try { localStorage.removeItem(`metrepi.chat.${tripId}`); } catch { /* ignore */ }
  },
  getRecentPlaces: (): Array<{ label: string; lat: number; lng: number }> => {
    try {
      const raw = localStorage.getItem('metrepi.recentPlaces');
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch { return []; }
  },
  addRecentPlace: (p: { label: string; lat: number; lng: number }): void => {
    try {
      const key = `${p.lat.toFixed(4)},${p.lng.toFixed(4)}`;
      const next = [{ label: p.label, lat: p.lat, lng: p.lng }, ...storage.getRecentPlaces().filter((x) => `${x.lat.toFixed(4)},${x.lng.toFixed(4)}` !== key)].slice(0, 4);
      localStorage.setItem('metrepi.recentPlaces', JSON.stringify(next));
    } catch { /* ignore */ }
  },
  getSavedPlaces: (): Array<{ id: string; label: string; lat: number; lng: number }> => {
    try {
      const raw = localStorage.getItem('metrepi.savedPlaces');
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  },
  setSavedPlaces: (places: Array<{ id: string; label: string; lat: number; lng: number }>): void => {
    localStorage.setItem('metrepi.savedPlaces', JSON.stringify(places.slice(0, 20)));
  },
  getPreferredRate: (): number => {
    const n = Number(localStorage.getItem('metrepi.preferredRate') || '');
    return Number.isFinite(n) && n > 0 ? n : 12;
  },
  setPreferredRate: (rate: number): void => {
    if (Number.isFinite(rate) && rate > 0) localStorage.setItem('metrepi.preferredRate', String(rate));
  },
  getFareConfig: (fallback: FareConfig): FareConfig => {
    try {
      const raw = localStorage.getItem('metrepi.fareConfig');
      return raw ? { ...fallback, ...JSON.parse(raw) } : fallback;
    } catch {
      return fallback;
    }
  },
  setFareConfig: (c: FareConfig): void => {
    localStorage.setItem('metrepi.fareConfig', JSON.stringify(c));
  },
};
