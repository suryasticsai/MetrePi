import { base64urlDecode, base64urlEncode } from './ids';
import { parseInvite } from './qr';
import type { DriverRecord } from './api';
import type { Trip, TripInvite } from './types';

/** Compact key map shared with the vanilla MetrePi app (app/js/store.js). */
const KEYMAP: Record<string, string> = {
  kind: 'k', rideId: 'r', qrToken: 'q', from: 'f', to: 't', km: 'd', rate: 'p', etaMin: 'e',
  fare: 'x', mode: 'm', passengerName: 'u', passengerPhone: 'ph', driverId: 'di', driverName: 'dn',
  expiresAt: 'ex', createdAt: 'c', fromLat: 'fla', fromLng: 'flo', toLat: 'tla', toLng: 'tlo',
  name: 'n', phone: 'pn', vehicleNo: 'vn', vehicleModel: 'vm', vehicleType: 'vt', licenseNo: 'ln',
  idProofType: 'idt', idProofNo: 'idn', route: 'rt', mileage: 'ml', approved: 'ap', preferredRate: 'pr',
  status: 'st', photoUrl: 'pu', licenseUrl: 'lu', idUrl: 'iu', vehicleUrl: 'vu', peerId: 'pid',
};
const REV: Record<string, string> = Object.fromEntries(Object.entries(KEYMAP).map(([k, v]) => [v, k]));

export interface ScannedPayload { [key: string]: unknown }

export type ScannedQr =
  | { kind: 'trip'; invite: TripInvite }
  | { kind: 'request'; payload: ScannedPayload; invite: TripInvite }
  | { kind: 'driver'; driver: DriverRecord & { approved?: boolean } }
  | { kind: 'unknown'; raw: string };

export function pack(data: ScannedPayload): ScannedPayload {
  const out: ScannedPayload = { v: 1 };
  Object.entries(data || {}).forEach(([k, v]) => {
    if (v === undefined || v === null || v === '') return;
    out[KEYMAP[k] || k] = v;
  });
  return out;
}

export function unpack(data: unknown): ScannedPayload {
  if (!data || typeof data !== 'object') return {};
  const src = data as Record<string, unknown>;
  const out: ScannedPayload = {};
  Object.entries(src).forEach(([k, v]) => {
    if (k === 'v') return;
    out[REV[k] || k] = v;
  });
  return out;
}

function decodeMaybe(code: string): ScannedPayload | null {
  try {
    const parsed = JSON.parse(base64urlDecode(code)) as unknown;
    if (!parsed || typeof parsed !== 'object') return null;
    return unpack(parsed);
  } catch {
    return null;
  }
}

function num(v: unknown): number | undefined {
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
}

function str(v: unknown): string {
  return v === undefined || v === null ? '' : String(v);
}

export function compactToInvite(p: ScannedPayload): TripInvite | null {
  const tripId = str(p.rideId || p.id);
  const qrToken = str(p.qrToken);
  if (!tripId || !qrToken) return null;
  const now = Date.now();
  return {
    v: 1,
    tripId,
    // Only backend-minted ids (ride_…) exist on the server; local trip ids don't.
    backendId: tripId.startsWith('ride_') ? tripId : undefined,
    peerId: str(p.peerId) || undefined,
    qrToken,
    pickup: { lat: num(p.fromLat) || 0, lng: num(p.fromLng) || 0, label: str(p.from) || 'Pickup not shared' },
    drop: { lat: num(p.toLat) || 0, lng: num(p.toLng) || 0, label: str(p.to) || 'Drop not shared' },
    distanceKm: num(p.km) || 0,
    perKmRate: num(p.rate) || num(p.preferredRate) || 0,
    suggestedRate: num(p.rate) || num(p.preferredRate) || 0,
    createdAt: num(p.createdAt) || now,
    expiresAt: num(p.expiresAt) || now,
  };
}

export function parseScannedQr(rawInput: string): ScannedQr {
  const raw = String(rawInput || '').trim();
  if (!raw) return { kind: 'unknown', raw };

  const webInvite = parseInvite(raw);
  if (webInvite) return { kind: 'trip', invite: webInvite };

  let code = '';
  let hashRoute = '';
  try {
    const u = new URL(raw);
    hashRoute = u.hash.replace(/^#\/?/, '');
    code = new URLSearchParams(hashRoute.split('?')[1] || '').get('d') || '';
  } catch {
    const m = raw.match(/[#?]d=([^&\s]+)/);
    if (m?.[1]) code = m[1];
    const t = raw.match(/[#/](invite|driver)\?/);
    if (t?.[1]) hashRoute = t[1];
  }

  let payload: ScannedPayload | null = code ? decodeMaybe(code) : null;
  if (!payload) {
    try {
      const direct = code || raw;
      payload = decodeMaybe(direct) || unpack(JSON.parse(direct) as unknown);
    } catch {
      payload = null;
    }
  }
  if (!payload) return { kind: 'unknown', raw };

  const kindValue = str(payload.kind);
  const isDriverPayload = kindValue === 'driver' || hashRoute.startsWith('driver') || (!!payload.driverId && !payload.rideId && !payload.id && !payload.from);
  if (isDriverPayload) {
    const driver = {
      id: str(payload.driverId || payload.id),
      name: str(payload.name) || 'Driver',
      phone: str(payload.phone),
      vehicleNo: str(payload.vehicleNo),
      vehicleModel: str(payload.vehicleModel),
      vehicleType: str(payload.vehicleType) || 'Auto',
      licenseNo: str(payload.licenseNo),
      licenceNo: str(payload.licenseNo),
      idProofType: str(payload.idProofType),
      idProofNo: str(payload.idProofNo),
      route: str(payload.route),
      mileage: str(payload.mileage),
      preferredRate: num(payload.preferredRate) || num(payload.rate),
      upiId: str(payload.upiId),
      status: str(payload.status) || (payload.approved ? 'APPROVED' : 'PENDING'),
      approved: payload.approved === true || payload.approved === 'true',
      photoUrl: str(payload.photoUrl),
      licenseUrl: str(payload.licenseUrl),
      idUrl: str(payload.idUrl),
      vehicleUrl: str(payload.vehicleUrl),
    } satisfies DriverRecord & { approved?: boolean };
    return { kind: 'driver', driver };
  }

  const invite = compactToInvite(payload);
  if (invite) return { kind: 'request', payload, invite };
  return { kind: 'unknown', raw };
}

function trimLabel(s: string, max = 26): string {
  const t = String(s || '').trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

/**
 * The passenger QR/share link — deliberately tiny (~330 chars total):
 * short keys, no route geometry (driver refetches from coordinates),
 * short labels (26 chars), 4dp coordinates, and no derivable fields
 * (createdAt / fare / etaMin / mode are dropped; the receiver recomputes
 * them). PeerJS id is only included for local-only trips — backend rides
 * sync over the server, so the code stays small and easy to scan.
 */
export function buildCompactInviteLink(trip: Trip, peerId?: string): string {
  const rate = Math.round((trip.agreedRate ?? trip.suggestedRate) * 10) / 10;
  const km = Math.round(trip.distanceKm * 100) / 100;
  const r4 = (n: number) => Math.round(n * 1e4) / 1e4;
  const isBackendRide = !!trip.backendId || trip.id.startsWith('ride_');
  return makeCompactLink('invite', {
    kind: 'ride',
    rideId: trip.id,
    qrToken: trip.qrToken,
    peerId: isBackendRide ? '' : (peerId ?? trip.peerId ?? ''),
    from: trimLabel(trip.pickup.label),
    to: trimLabel(trip.drop.label),
    fromLat: r4(trip.pickup.lat),
    fromLng: r4(trip.pickup.lng),
    toLat: r4(trip.drop.lat),
    toLng: r4(trip.drop.lng),
    km,
    rate,
    expiresAt: trip.expiresAt,
  });
}

export function makeCompactLink(route: 'invite' | 'driver', payload: ScannedPayload): string {
  const base = typeof window !== 'undefined' && window.location
    ? `${window.location.origin}${window.location.pathname}`
    : './';
  return `${base}#/${route}?d=${base64urlEncode(JSON.stringify(pack(payload)))}`;
}
