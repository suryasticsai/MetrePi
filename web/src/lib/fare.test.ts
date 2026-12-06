import { describe, expect, it } from 'vitest';
import { DEFAULT_FARE_CONFIG } from './constants';
import { calculateFare, clampRate, isNightTime, isRateClamped, money, suggestedRate } from './fare';

describe('clampRate', () => {
  it('clamps below floor and above ceiling', () => {
    expect(clampRate(1)).toBe(DEFAULT_FARE_CONFIG.rateFloor);
    expect(clampRate(9999)).toBe(DEFAULT_FARE_CONFIG.rateCeiling);
    expect(clampRate(15)).toBe(15);
  });
  it('treats non-finite as suggested min', () => {
    expect(clampRate(NaN)).toBe(DEFAULT_FARE_CONFIG.suggestedMinRate);
    expect(isRateClamped(NaN)).toBe(true);
  });
});

describe('isNightTime', () => {
  const cfg = { ...DEFAULT_FARE_CONFIG, nightStartHour: 22, nightEndHour: 6 };
  it('wraps past midnight', () => {
    expect(isNightTime(new Date(2024, 0, 1, 23, 0), cfg)).toBe(true);
    expect(isNightTime(new Date(2024, 0, 1, 2, 0), cfg)).toBe(true);
    expect(isNightTime(new Date(2024, 0, 1, 12, 0), cfg)).toBe(false);
    expect(isNightTime(new Date(2024, 0, 1, 6, 0), cfg)).toBe(false);
    expect(isNightTime(new Date(2024, 0, 1, 22, 0), cfg)).toBe(true);
  });
});

describe('calculateFare — README formula', () => {
  it('final = base + km×rate + night', () => {
    const f = calculateFare(10, 15, DEFAULT_FARE_CONFIG, new Date(2024, 0, 1, 12, 0));
    expect(f.distanceFare).toBe(150);
    expect(f.baseFare).toBe(DEFAULT_FARE_CONFIG.baseFare);
    expect(f.nightApplied).toBe(false);
    expect(f.total).toBe(DEFAULT_FARE_CONFIG.baseFare + 150);
  });
  it('applies night surcharge', () => {
    const f = calculateFare(10, 15, DEFAULT_FARE_CONFIG, new Date(2024, 0, 1, 23, 0));
    expect(f.nightApplied).toBe(true);
    expect(f.nightSurcharge).toBe(DEFAULT_FARE_CONFIG.nightSurcharge);
    expect(f.total).toBe(DEFAULT_FARE_CONFIG.baseFare + 150 + DEFAULT_FARE_CONFIG.nightSurcharge);
  });
  it('clamps agreed rate', () => {
    const f = calculateFare(10, 9999, DEFAULT_FARE_CONFIG, new Date(2024, 0, 1, 12, 0));
    expect(f.agreedRate).toBe(DEFAULT_FARE_CONFIG.rateCeiling);
    expect(f.rateClamped).toBe(true);
  });
  it('zero/negative distance → no distance fare', () => {
    expect(calculateFare(0, 15, DEFAULT_FARE_CONFIG, new Date()).distanceFare).toBe(0);
    expect(calculateFare(-5, 15, DEFAULT_FARE_CONFIG, new Date()).distanceKm).toBe(0);
  });
});

describe('money + suggestedRate', () => {
  it('formats 2dp', () => { expect(money(1.1)).toBe('1.10'); expect(money(1.5)).toBe('1.50'); });
  it('suggested midpoint clamped', () => expect(suggestedRate()).toBeGreaterThanOrEqual(DEFAULT_FARE_CONFIG.rateFloor));
});
