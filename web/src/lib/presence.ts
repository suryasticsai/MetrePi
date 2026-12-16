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

const CAR_SVG = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 17h14M6 17l1.5-6h9L18 17"/><path d="M4 17v2h3v-2M17 17v2h3v-2"/><circle cx="8" cy="17" r="1.5"/><circle cx="16" cy="17" r="1.5"/><path d="M7 11 9 6h6l2 5"/></svg>';
const PERSON_SVG = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 4-6 8-6s8 2 8 6"/></svg>';

/** Presence entries → map markers (drivers/passengers as vehicle pins). */
export function toPresenceMarkers(entries: PresenceEntry[], opts: Opts = {}): MapMarker[] {
  return entries
    .filter((e) => e.userId !== opts.meId)
    .filter((e) => {
      if (!opts.center || !opts.radiusKm) return true;
      return haversineKm(opts.center, e) <= opts.radiusKm;
    })
    .map((e) => {
      const isDriver = e.role === 'driver';
      const stale = (e as PresenceEntry & { stale?: boolean }).stale === true;
      const lastSeenAt = (e as PresenceEntry & { lastSeenAt?: number }).lastSeenAt;
      const bits = [e.name || (isDriver ? 'Driver' : 'Passenger')];
      if (stale) {
        bits.push(lastSeenAt ? `last seen ${Math.max(1, Math.round((Date.now() - lastSeenAt) / 60000))} min ago` : 'last seen');
      } else {
        if (isDriver && e.vehicleNo) bits.push(e.vehicleNo);
        if (e.preferredRate) bits.push(`₹${money(Number(e.preferredRate))}/km`);
      }
      return {
        lat: e.lat,
        lng: e.lng,
        kind: isDriver ? 'driver' as const : 'pickup' as const,
        label: bits.join(' · '),
        html: `<span class="presence-pin ${isDriver ? 'driver' : 'passenger'}${stale ? ' sleep' : ''}" title="${isDriver ? 'Driver' : 'Passenger'}${stale ? ' (last seen)' : ''}">${isDriver ? CAR_SVG : PERSON_SVG}</span>`,
        actionId: !stale && isDriver && opts.driverActionLabel && e.driverId ? e.driverId : undefined,
        actionLabel: !stale && isDriver && opts.driverActionLabel && e.driverId ? opts.driverActionLabel : undefined,
      };
    });
}

export function nearbyDrivers(entries: PresenceEntry[], center?: LatLng, radiusKm = 5, meId?: string): PresenceEntry[] {
  return entries.filter((e) => e.role === 'driver' && e.userId !== meId && (!center || haversineKm(center, e) <= radiusKm));
}
