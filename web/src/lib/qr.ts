import QRCode from 'qrcode';
import { base64urlDecode, base64urlEncode } from './ids';
import { QR_TTL_MS } from './constants';
import type { Trip, TripInvite } from './types';

/** Render `text` to an SVG string QR (no canvas needed). */
export async function qrSvg(text: string, size = 240): Promise<string> {
  return QRCode.toString(text, {
    type: 'svg',
    width: size,
    margin: 1,
    errorCorrectionLevel: 'L',
    color: { dark: '#0b0b0b', light: '#ffffff' },
  });
}

function trimPlace(p: Trip['pickup']): Trip['pickup'] {
  return { ...p, label: p.label.length > 90 ? `${p.label.slice(0, 89)}…` : p.label };
}

/** Build the single-use QR payload from a trip. */
export function buildInvite(trip: Trip, peerId?: string): TripInvite {
  return {
    v: 1,
    tripId: trip.id,
    qrToken: trip.qrToken,
    peerId: peerId ?? trip.peerId,
    pickup: trimPlace(trip.pickup),
    drop: trimPlace(trip.drop),
    distanceKm: trip.distanceKm,
    perKmRate: trip.agreedRate ?? trip.suggestedRate,
    suggestedRate: trip.suggestedRate,
    createdAt: trip.createdAt,
    expiresAt: trip.expiresAt,
    // routeGeometry intentionally NOT in QR (too big); driver re-routes via OSRM.
  };
}

export function inviteToString(invite: TripInvite): string {
  return JSON.stringify(invite);
}

/** Shareable link that carries the whole invite (works without any server). */
export function inviteLink(invite: TripInvite): string {
  const base = `${window.location.origin}${window.location.pathname}`;
  return `${base}#trip=${base64urlEncode(inviteToString(invite))}`;
}

/** Parse a scanned QR string or shared link back into a TripInvite. */
export function parseInvite(raw: string): TripInvite | null {
  const text = raw.trim();
  if (!text) return null;
  let payload = text;
  const hashMatch = text.match(/[#&]trip=([^&\s]+)/);
  if (hashMatch?.[1]) payload = hashMatch[1];
  try {
    const json = payload.startsWith('{') ? payload : base64urlDecode(payload);
    const obj = JSON.parse(json) as Partial<TripInvite>;
    if (obj && obj.v === 1 && typeof obj.tripId === 'string' && typeof obj.qrToken === 'string') {
      return obj as TripInvite;
    }
    return null;
  } catch {
    return null;
  }
}

/** Single-use QR validity check. */
export function isInviteFresh(invite: TripInvite, now = Date.now()): boolean {
  return now < invite.expiresAt;
}

export { QR_TTL_MS };
