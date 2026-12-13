import type { PresenceEntry } from './api';
import { haversineKm } from './geo';
import { money } from './fare';
import type { MapMarker } from '../components/MapView';
import type { LatLng } from './types';

interface Opts {
  meId?: string;
  center?: LatLng;
  radiusKm?: number;
  /** When set, driver pins get a tappable popup action with this label. */
  driverActionLabel?: string;
}

/** Presence entries → map markers (drivers/passengers as letter pins). */
export function toPresenceMarkers(entries: PresenceEntry[], opts: Opts = {}): MapMarker[] {
  return entries
    .filter((e) => e.userId !== opts.meId)
    .filter((e) => {
      if (!opts.center || !opts.radiusKm) return true;
      return haversineKm(opts.center, e) <= opts.radiusKm;
    })
    .map((e) => {
      const isDriver = e.role === 'driver';
      const vt = String(e.vehicleType || '').toLowerCase();
      const glyph = !isDriver ? '👤' : vt.includes('auto') || vt.includes('shared') ? '🛺' : vt.includes('truck') ? '🚚' : '🚙';
      const bits = [e.name || (isDriver ? 'Driver' : 'Passenger')];
      if (isDriver && e.vehicleNo) bits.push(e.vehicleNo);
      if (e.preferredRate) bits.push(`₹${money(Number(e.preferredRate))}/km`);
      return {
        lat: e.lat,
        lng: e.lng,
        kind: isDriver ? 'driver' as const : 'pickup' as const,
        label: bits.join(' · '),
        html: `<span class="presence-pin ${isDriver ? 'driver' : 'passenger'}" title="${isDriver ? 'Driver' : 'Passenger'}">${glyph}</span>`,
        actionId: isDriver && opts.driverActionLabel && e.driverId ? e.driverId : undefined,
        actionLabel: isDriver && opts.driverActionLabel && e.driverId ? opts.driverActionLabel : undefined,
      };
    });
}

export function nearbyDrivers(entries: PresenceEntry[], center?: LatLng, radiusKm = 5, meId?: string): PresenceEntry[] {
  return entries.filter((e) => e.role === 'driver' && e.userId !== meId && (!center || haversineKm(center, e) <= radiusKm));
}
