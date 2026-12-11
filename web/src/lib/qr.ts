import QRCode from 'qrcode';
import type { Trip, TripInvite } from './types';
import { base64urlDecode, base64urlEncode } from './ids';

export function trimPlace(p: Trip['pickup']): Trip['pickup'] {
  return { ...p, label: p.label.length > 90 ? `${p.label.slice(0, 89)}…` : p.label };
}

export function buildInvite(trip: Trip, peerId?: string): TripInvite {
  return {
    v: 1,
    tripId: trip.id,
    backendId: trip.backendId,
    qrToken: trip.qrToken,
    peerId: peerId ?? trip.peerId,
    pickup: trimPlace(trip.pickup),
    drop: trimPlace(trip.drop),
    distanceKm: trip.distanceKm,
    perKmRate: trip.agreedRate ?? trip.suggestedRate,
    suggestedRate: trip.suggestedRate,
    createdAt: trip.createdAt,
    expiresAt: trip.expiresAt,
    routeGeometry: trip.routeGeometry,
    routeDurationSec: trip.routeDurationSec,
  };
}

export function inviteToString(invite: TripInvite): string {
  return JSON.stringify(invite);
}

export function inviteLink(invite: TripInvite): string {
  const base = `${window.location.origin}${window.location.pathname}`;
  return `${base}#trip=${base64urlEncode(inviteToString(invite))}`;
}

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

export function isInviteFresh(invite: TripInvite, now = Date.now()): boolean {
  return now < invite.expiresAt;
}


export async function qrSvg(text: string, size = 240): Promise<string> {
  return QRCode.toString(text, {
    type: 'svg', width: size, margin: 1, errorCorrectionLevel: 'L',
    color: { dark: '#000000', light: '#ffffff' },
  });
}
