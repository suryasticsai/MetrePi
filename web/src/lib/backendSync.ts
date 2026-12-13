import type { BackendRideRecord, BackendNotification, DriverRecord } from './api';
import type { ChatMessage } from './chat';
import { calculateFare } from './fare';
import type { FareConfig, Offer, Role, Trip, TripPing } from './types';

export type BackendMessage = { id?: string; at: number | string; phone?: string; by: string; name: string; text: string };
export type BackendOfferRecord = { id?: string; actor?: string; role?: string; rate?: number | string; perKmRate?: number | string; status?: string; createdAt?: number | string; expiresAt?: number | string };

const num = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const str = (v: unknown) => (v === undefined || v === null ? '' : String(v));

export function backendActor(record: BackendOfferRecord): Role {
  return String(record.role || '') === 'driver' ? 'driver' : 'passenger';
}

export function mapBackendOffers(records: BackendOfferRecord[] = []): Offer[] {
  return records
    .map((r) => ({
      id: str(r.id) || `backend_${num(r.createdAt)}_${num(r.rate || r.perKmRate)}`,
      actor: backendActor(r),
      perKmRate: num(r.rate ?? r.perKmRate),
      createdAt: num(r.createdAt),
      expiresAt: num(r.expiresAt),
    }))
    .filter((o) => o.perKmRate > 0)
    .sort((a, b) => a.createdAt - b.createdAt);
}

export function mergeBackendMessages(local: ChatMessage[], remote: BackendMessage[] = []): ChatMessage[] {
  const byKey = new Map<string, ChatMessage>();
  const keyFor = (m: ChatMessage) => m.id.startsWith('backend_') ? m.id : `${m.role}|${m.name}|${m.text}|${m.ts}`;
  local.forEach((m) => byKey.set(m.id && !m.id.includes('_') ? m.id : keyFor(m), m));
  // also index local by content so close server timestamps do not duplicate a peer message
  const contentKeys = new Set(local.map((m) => `${m.role}|${m.name}|${m.text}`));
  remote.forEach((r) => {
    const role: Role = String(r.by) === 'driver' ? 'driver' : 'passenger';
    const id = r.id || `backend_${num(r.at)}_${role}_${r.text}`;
    const mapped: ChatMessage = { id, role, name: r.name || (role === 'driver' ? 'Driver' : 'Passenger'), text: r.text, ts: num(r.at) };
    if (byKey.has(id)) return;
    // Installed backend now returns the client id; older rows do not. Avoid re-adding our own just-sent text.
    if (!r.id && contentKeys.has(`${role}|${mapped.name}|${mapped.text}`)) return;
    byKey.set(id.startsWith('backend_') ? id : keyFor(mapped), mapped);
  });
  return [...byKey.values()].sort((a, b) => a.ts - b.ts).slice(-100);
}

export function mergePings(local: TripPing[] = [], remote: Array<{ lat: number | string; lng: number | string; ts: number | string }> = []): TripPing[] {
  const map = new Map<string, TripPing>();
  const key = (p: TripPing) => `${p.ts}|${p.lat.toFixed(6)}|${p.lng.toFixed(6)}`;
  local.forEach((p) => map.set(key(p), p));
  remote.forEach((r) => {
    const p: TripPing = { lat: num(r.lat), lng: num(r.lng), ts: num(r.ts) };
    if (p.lat || p.lng) map.set(key(p), p);
  });
  return [...map.values()].sort((a, b) => a.ts - b.ts).slice(-200);
}

export function driverProfileFromRecord(record?: DriverRecord | null, current?: Trip['driver']): Trip['driver'] | undefined {
  if (!record) return current;
  // Sheets often returns phone cells as NUMBERS — always coerce before string ops.
  const digitsOnly = String(record.phone ?? '').replace(/\D/g, '');
  const phoneMasked = digitsOnly.length >= 10
    ? `${digitsOnly.slice(-10, -8)}•••••${digitsOnly.slice(-4)}`
    : current?.phoneMasked;
  return {
    name: record.name || current?.name || 'Driver',
    phoneMasked,
    vehicleNo: record.vehicleNo || current?.vehicleNo || '',
    vehicleModel: record.vehicleModel || current?.vehicleModel,
    vehicleType: record.vehicleType || current?.vehicleType,
    mileage: record.mileage || current?.mileage,
    route: record.route || current?.route,
    licenceNo: record.licenseNo || record.licenceNo || current?.licenceNo || '',
    upiId: record.upiId || current?.upiId,
    rating: current?.rating,
    kycStatus: record.status === 'APPROVED' ? 'verified' : 'captured',
    photoUrl: record.photoUrl || current?.photoUrl,
    licenseUrl: record.licenseUrl || current?.licenseUrl,
    idUrl: record.idUrl || current?.idUrl,
    vehicleUrl: record.vehicleUrl || current?.vehicleUrl,
  };
}

export function mergeBackendRide(trip: Trip, ride: BackendRideRecord, offers: BackendOfferRecord[] = [], driverRecord?: DriverRecord | null, config?: FareConfig): Trip {
  // Terminal local states are final: a stale backend PENDING row must never
  // resurrect a cancelled/expired ride over and over again.
  if (trip.negotiation.state === 'CANCELLED' || trip.negotiation.state === 'EXPIRED') return trip;
  // Declined offers are a driver passing — never a negotiation round, and the
  // passenger ride stays alive (PENDING) for the next driver.
  const mappedOffers = mapBackendOffers((offers || []).filter((o) => String(o.status || '') !== 'DECLINED'));
  const status = str(ride.status).toUpperCase();
  const agreedRate = num(ride.agreedRate) || mappedOffers.slice().reverse().find((o) => o.actor)?.perKmRate || undefined;
  const latest = mappedOffers[mappedOffers.length - 1];
  let negotiation = trip.negotiation;

  if (status === 'REJECTED') {
    negotiation = { ...negotiation, state: 'CANCELLED', currentOffer: undefined, offers: mappedOffers.length ? mappedOffers : negotiation.offers, rounds: mappedOffers.length || negotiation.rounds };
  } else if (['AGREED', 'IN_PROGRESS', 'COMPLETED'].includes(status)) {
    const state = status === 'IN_PROGRESS' ? 'IN_PROGRESS' : status === 'COMPLETED' ? 'COMPLETED' : 'AGREED';
    negotiation = {
      ...negotiation,
      state,
      offers: mappedOffers.length ? mappedOffers : negotiation.offers,
      currentOffer: undefined,
      agreedRate: agreedRate || negotiation.agreedRate,
      rounds: mappedOffers.length || negotiation.rounds,
    };
  } else if (mappedOffers.length && latest) {
    // Never downgrade a locally agreed/in-progress/completed trip back to an
    // open offer just because the backend row still says PENDING.
    const localLocked = ['AGREED', 'IN_PROGRESS', 'COMPLETED'].includes(trip.negotiation.state);
    negotiation = localLocked
      ? { ...negotiation, offers: mappedOffers.length ? mappedOffers : negotiation.offers, rounds: mappedOffers.length || negotiation.rounds }
      : {
          ...negotiation,
          state: latest.actor === 'driver' ? 'COUNTERED' : 'OFFERED',
          offers: mappedOffers,
          currentOffer: latest,
          rounds: mappedOffers.length,
        };
  }

  const km = num(ride.km) || trip.distanceKm;
  const next: Trip = {
    ...trip,
    backendId: ride.id || trip.backendId,
    qrToken: str(ride.qrToken) || trip.qrToken,
    pickup: {
      lat: num(ride.fromLat) || trip.pickup.lat,
      lng: num(ride.fromLng) || trip.pickup.lng,
      label: str(ride.from) || trip.pickup.label,
    },
    drop: {
      lat: num(ride.toLat) || trip.drop.lat,
      lng: num(ride.toLng) || trip.drop.lng,
      label: str(ride.to) || trip.drop.label,
    },
    distanceKm: km,
    suggestedRate: num(ride.rate) || trip.suggestedRate,
    agreedRate: agreedRate || trip.agreedRate,
    negotiation,
    driver: driverProfileFromRecord(driverRecord, trip.driver),
    startedAt: num(ride.startAt) || trip.startedAt,
    endedAt: num(ride.endAt) || trip.endedAt,
  };
  if (status === 'COMPLETED' && config) {
    const actualKm = num(ride.actualKm) || km;
    next.finalFare = calculateFare(actualKm, agreedRate || num(ride.rate) || trip.suggestedRate, config, new Date(num(ride.endAt) || Date.now()));
  }
  return next;
}

export function backendRideToTrip(ride: BackendRideRecord, offers: BackendOfferRecord[] = [], driverRecord?: DriverRecord | null, config?: FareConfig): Trip {
  const now = Date.now();
  const base: Trip = {
    id: ride.id,
    backendId: ride.id,
    qrToken: str(ride.qrToken),
    createdAt: num(ride.createdAt) || now,
    expiresAt: num(ride.expiresAt) || now,
    pickup: { lat: num(ride.fromLat), lng: num(ride.fromLng), label: str(ride.from) || 'Pickup not shared' },
    drop: { lat: num(ride.toLat), lng: num(ride.toLng), label: str(ride.to) || 'Drop not shared' },
    distanceKm: num(ride.km),
    suggestedRate: num(ride.rate),
    agreedRate: num(ride.agreedRate) || undefined,
    negotiation: { state: ride.status === 'IN_PROGRESS' ? 'IN_PROGRESS' : ride.status === 'COMPLETED' ? 'COMPLETED' : ride.status === 'AGREED' ? 'AGREED' : 'QR_GENERATED', rounds: 0, offers: [], qrToken: str(ride.qrToken), qrExpiresAt: num(ride.expiresAt) || undefined },
    driver: driverRecord ? driverProfileFromRecord(driverRecord) : (ride.driverName ? { name: ride.driverName, vehicleNo: '', licenceNo: '', kycStatus: 'captured' } : undefined),
    startedAt: num(ride.startAt) || undefined,
    endedAt: num(ride.endAt) || undefined,
    pings: [],
  };
  return mergeBackendRide(base, ride, offers, driverRecord, config);
}

export function backendNotificationToLocal(n: BackendNotification) {
  return { id: n.id, title: n.title || 'MetrePi notice', body: n.body || '', at: num(n.at), read: false, kind: 'backend' as const, rideId: n.rideId || undefined };
}
