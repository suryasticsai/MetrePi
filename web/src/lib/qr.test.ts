import { describe, expect, it } from 'vitest';
import { base64urlDecode, base64urlEncode } from './ids';
import { isInviteFresh, parseInvite } from './qr';
import type { TripInvite } from './types';

const invite: TripInvite = {
  v: 1,
  tripId: 'trip123',
  qrToken: 'tok456',
  peerId: 'metrepi_abc',
  pickup: { lat: 12.97, lng: 77.59, label: 'A' },
  drop: { lat: 12.98, lng: 77.60, label: 'B' },
  distanceKm: 3.2,
  perKmRate: 15,
  suggestedRate: 15,
  createdAt: 1000,
  expiresAt: 1000 + 300_000,
};

describe('base64url', () => {
  it('round-trips unicode', () => {
    const s = 'héllo 🛺 → world';
    expect(base64urlDecode(base64urlEncode(s))).toBe(s);
  });
});

describe('parseInvite', () => {
  it('parses raw JSON', () => {
    expect(parseInvite(JSON.stringify(invite))?.tripId).toBe('trip123');
  });
  it('parses a #trip= link', () => {
    const link = `https://suryasticsai.github.io/MetrePi/#trip=${base64urlEncode(JSON.stringify(invite))}`;
    const p = parseInvite(link);
    expect(p?.tripId).toBe('trip123');
    expect(p?.qrToken).toBe('tok456');
  });
  it('rejects junk', () => {
    expect(parseInvite('hello')).toBeNull();
    expect(parseInvite('')).toBeNull();
    expect(parseInvite(JSON.stringify({ v: 2 }))).toBeNull();
  });
});

describe('isInviteFresh', () => {
  it('checks TTL', () => {
    expect(isInviteFresh(invite, 1000)).toBe(true);
    expect(isInviteFresh(invite, invite.expiresAt)).toBe(false);
    expect(isInviteFresh(invite, invite.expiresAt + 1)).toBe(false);
  });
});
