import type { DriverProfile, FareConfig, Trip } from './types';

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
