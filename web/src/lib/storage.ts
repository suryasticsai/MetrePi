import { STORAGE_KEYS } from './constants';
import type { DriverProfile, FareConfig, Trip } from './types';

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function write(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage full / disabled — app still works in-memory */
  }
}

export const storage = {
  getTrip: (): Trip | null => read<Trip | null>(STORAGE_KEYS.trip, null),
  setTrip: (t: Trip | null): void => (t ? write(STORAGE_KEYS.trip, t) : localStorage.removeItem(STORAGE_KEYS.trip)),

  getDriver: (): DriverProfile | null => read<DriverProfile | null>(STORAGE_KEYS.driver, null),
  setDriver: (d: DriverProfile | null): void =>
    d ? write(STORAGE_KEYS.driver, d) : localStorage.removeItem(STORAGE_KEYS.driver),

  getPassengerName: (): string => read<string>(STORAGE_KEYS.passengerName, ''),
  setPassengerName: (n: string): void => write(STORAGE_KEYS.passengerName, n),

  getEmergencyContact: (): string => read<string>(STORAGE_KEYS.emergencyContact, ''),
  setEmergencyContact: (n: string): void => write(STORAGE_KEYS.emergencyContact, n),

  getFareConfig: (fallback: FareConfig): FareConfig => read<FareConfig>(STORAGE_KEYS.fareConfig, fallback),
  setFareConfig: (c: FareConfig): void => write(STORAGE_KEYS.fareConfig, c),

  getHistory: (): Trip[] => read<Trip[]>(STORAGE_KEYS.history, []),
  pushHistory: (t: Trip): void => {
    const hist = read<Trip[]>(STORAGE_KEYS.history, []);
    write(STORAGE_KEYS.history, [t, ...hist].slice(0, 50));
  },
};
