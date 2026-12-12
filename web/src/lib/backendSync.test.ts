import { describe, expect, it } from 'vitest';
import { backendNotificationToLocal, driverProfileFromRecord, mergeBackendMessages, mergeBackendRide } from './backendSync';
import type { DriverRecord } from './api';
import type { Trip } from './types';
import { DEFAULT_FARE_CONFIG } from './constants';

const baseTrip = (over: Partial<Trip> = {}): Trip => ({
  id: 'ride_1',
  backendId: 'ride_1',
  qrToken: 'tok',
  createdAt: 1000,
  expiresAt: 2000,
  pickup: { lat: 16.5, lng: 80.6, label: 'A' },
  drop: { lat: 16.6, lng: 80.7, label: 'B' },
  distanceKm: 10,
  suggestedRate: 14,
  negotiation: { state: 'QR_GENERATED', rounds: 0, offers: [] },
  pings: [],
  ...over,
});

describe('backendSync merges', () => {
  it('maps backend offers and does not downgrade a locally agreed trip', () => {
    const agreed = baseTrip({ negotiation: { state: 'AGREED', rounds: 1, offers: [], agreedRate: 15 } });
    const merged = mergeBackendRide(agreed, { id: 'ride_1', status: 'PENDING', km: 10, rate: 14 }, [
      { id: 'of1', role: 'driver', rate: 16, createdAt: 1500, expiresAt: 9000 },
    ], null, DEFAULT_FARE_CONFIG);
    expect(merged.negotiation.state).toBe('AGREED');
    expect(merged.negotiation.offers).toHaveLength(1);
  });

  it('applies agreed backend status with the agreed rate', () => {
    const merged = mergeBackendRide(baseTrip(), { id: 'ride_1', status: 'AGREED', km: 10, rate: 15, agreedRate: 15 }, [
      { id: 'of1', role: 'passenger', rate: 15, createdAt: 1500, expiresAt: 9000 },
    ], null, DEFAULT_FARE_CONFIG);
    expect(merged.negotiation.state).toBe('AGREED');
    expect(merged.agreedRate).toBe(15);
  });

  it('never resurrects a cancelled or expired local trip from a stale backend row', () => {
    const cancelled = baseTrip({ negotiation: { state: 'CANCELLED', rounds: 1, offers: [] } });
    const merged = mergeBackendRide(cancelled, { id: 'ride_1', status: 'PENDING', km: 10, rate: 14 }, [
      { id: 'of1', role: 'driver', rate: 16, createdAt: 1500, expiresAt: 9000 },
    ], null, DEFAULT_FARE_CONFIG);
    expect(merged).toBe(cancelled);
    const expired = baseTrip({ negotiation: { state: 'EXPIRED', rounds: 0, offers: [] } });
    expect(mergeBackendRide(expired, { id: 'ride_1', status: 'AGREED', agreedRate: 15 }, []).negotiation.state).toBe('EXPIRED');
  });

  it('ignores declined offers — the passenger ride stays pending, not cancelled', () => {
    const merged = mergeBackendRide(baseTrip(), { id: 'ride_1', status: 'PENDING', km: 10, rate: 14 }, [
      { id: 'of1', role: 'passenger', rate: 14, createdAt: 1400, expiresAt: 9000 },
      { id: 'of2', role: 'driver', rate: 14, status: 'DECLINED', createdAt: 1500, expiresAt: 9000 },
    ], null, DEFAULT_FARE_CONFIG);
    expect(merged.negotiation.state).toBe('OFFERED');
    expect(merged.negotiation.currentOffer?.actor).toBe('passenger');
    expect(merged.negotiation.offers.map((o) => o.id)).toEqual(['of1']);
  });

  it('dedupes chat by backend message id and keeps local messages', () => {
    const local = [{ id: 'local1', role: 'passenger' as const, name: 'Asha', text: 'Hello', ts: 100 }];
    const merged = mergeBackendMessages(local, [
      { id: 'local1', at: 100, by: 'passenger', name: 'Asha', text: 'Hello' },
      { id: 'srv2', at: 200, by: 'driver', name: 'Ravi', text: 'Hi there' },
    ]);
    expect(merged).toHaveLength(2);
    expect(merged[1]?.text).toBe('Hi there');
  });

  it('masks a numeric Sheets phone without crashing (regression: phone.replace)', () => {
    const rec = { id: 'drv1', name: 'Ravi', phone: 8341277188, vehicleNo: 'AP07X', licenseNo: 'DL1', status: 'APPROVED' } as unknown as DriverRecord;
    const p = driverProfileFromRecord(rec);
    expect(p?.phoneMasked).toBe('83•••••7188');
    const rec2 = { ...rec, phone: '+91 83412 77188' } as unknown as DriverRecord;
    expect(driverProfileFromRecord(rec2)?.phoneMasked).toBe('83•••••7188');
  });

  it('converts backend notifications without losing shape', () => {
    const n = backendNotificationToLocal({ id: 'notif_1', at: 5000, target: 'all', title: 'Hello', body: 'World' });
    expect(n.id).toBe('notif_1');
    expect(n.title).toBe('Hello');
    expect(n.body).toBe('World');
    expect(n.kind).toBe('backend');
  });
});
