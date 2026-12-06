import { describe, expect, it } from 'vitest';
import { fallbackRoadDistanceKm, haversineKm, isValidLatLng, traceDistanceKm } from './geo';

describe('haversineKm', () => {
  it('zero for same point', () => expect(haversineKm({ lat: 12.9, lng: 77.5 }, { lat: 12.9, lng: 77.5 })).toBe(0));
  it('~111km per degree latitude', () => {
    const d = haversineKm({ lat: 0, lng: 0 }, { lat: 1, lng: 0 });
    expect(d).toBeGreaterThan(110);
    expect(d).toBeLessThan(112);
  });
});

describe('traceDistanceKm', () => {
  it('sums legs', () => {
    const d = traceDistanceKm([{ lat: 0, lng: 0 }, { lat: 0, lng: 1 }, { lat: 0, lng: 2 }]);
    expect(d).toBeGreaterThan(221);
    expect(d).toBeLessThan(225);
  });
});

describe('isValidLatLng', () => {
  it('rejects out of range', () => {
    expect(isValidLatLng({ lat: 91, lng: 0 })).toBe(false);
    expect(isValidLatLng({ lat: 0, lng: 181 })).toBe(false);
    expect(isValidLatLng({ lat: NaN, lng: 0 })).toBe(false);
    expect(isValidLatLng({ lat: 12.9, lng: 77.5 })).toBe(true);
  });
});

describe('fallbackRoadDistanceKm', () => {
  it('straight-line ×1.3', () => {
    const straight = haversineKm({ lat: 0, lng: 0 }, { lat: 0, lng: 1 });
    expect(fallbackRoadDistanceKm({ lat: 0, lng: 0 }, { lat: 0, lng: 1 })).toBeCloseTo(straight * 1.3, 5);
  });
});
