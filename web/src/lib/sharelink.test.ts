import { describe, expect, it } from 'vitest';
import { base64urlEncode } from './ids';
import { makeCompactLink, pack, parseScannedQr, unpack } from './sharelink';

function compactUrl(route: 'invite' | 'driver', payload: Record<string, unknown>): string {
  return `https://example.github.io/MetrePi/metrepi/#/${route}?d=` + base64urlEncode(JSON.stringify(pack(payload)));
}

describe('compact share links', () => {
  it('packs long keys to the shared short map and unpacks them back', () => {
    const packed = pack({ kind: 'driver', driverId: 'drv_1', vehicleNo: 'AP07AX4821', preferredRate: 14, empty: '' });
    expect(packed.v).toBe(1);
    expect(packed.di).toBe('drv_1');
    expect(packed.vn).toBe('AP07AX4821');
    expect(packed.empty).toBeUndefined();
    const back = unpack(packed);
    expect(back.driverId).toBe('drv_1');
    expect(back.preferredRate).toBe(14);
  });

  it('parses a compact ride invite from a URL opened by an external camera', () => {
    const url = compactUrl('invite', {
      kind: 'ride', rideId: 'ride_abc123', qrToken: 'tok_xyz', from: 'Kothapet', to: 'AU College',
      fromLat: 16.5, fromLng: 80.6, toLat: 16.51, toLng: 80.62, km: 12.4, rate: 15, etaMin: 22,
      fare: 186, passengerName: 'Asha', expiresAt: Date.now() + 60000,
    });
    const parsed = parseScannedQr(url);
    expect(parsed.kind).toBe('request');
    if (parsed.kind === 'request') {
      expect(parsed.invite.tripId).toBe('ride_abc123');
      expect(parsed.invite.backendId).toBe('ride_abc123');
      expect(parsed.invite.qrToken).toBe('tok_xyz');
      expect(parsed.invite.distanceKm).toBe(12.4);
      expect(parsed.invite.perKmRate).toBe(15);
      expect(parsed.invite.pickup.label).toBe('Kothapet');
      expect(parsed.invite.drop.lat).toBe(16.51);
    }
  });

  it('parses a driver profile QR into a public driver view', () => {
    const url = compactUrl('driver', {
      kind: 'driver', driverId: 'drv_9', name: 'Ravi Kumar', vehicleNo: 'AP07AX4821',
      vehicleModel: 'Bajaj RE', vehicleType: 'Auto', licenseNo: 'DL123', preferredRate: 13,
      approved: true, status: 'APPROVED', mileage: '28',
    });
    const parsed = parseScannedQr(url);
    expect(parsed.kind).toBe('driver');
    if (parsed.kind === 'driver') {
      expect(parsed.driver.id).toBe('drv_9');
      expect(parsed.driver.name).toBe('Ravi Kumar');
      expect(parsed.driver.vehicleNo).toBe('AP07AX4821');
      expect(parsed.driver.preferredRate).toBe(13);
      expect(parsed.driver.approved).toBe(true);
    }
  });

  it('makes driver links that round-trip through the parser', () => {
    const link = makeCompactLink('driver', { kind: 'driver', driverId: 'drv_2', name: 'Meena', vehicleNo: 'TS09ZZ9999', preferredRate: 12 });
    const parsed = parseScannedQr(link);
    expect(parsed.kind).toBe('driver');
    if (parsed.kind === 'driver') expect(parsed.driver.id).toBe('drv_2');
  });

  it('returns unknown for unrelated text', () => {
    expect(parseScannedQr('hello world').kind).toBe('unknown');
    expect(parseScannedQr('').kind).toBe('unknown');
  });
});
