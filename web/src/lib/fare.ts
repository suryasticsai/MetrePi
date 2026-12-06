import { DEFAULT_FARE_CONFIG } from './constants';
import type { FareBreakdown, FareConfig } from './types';

/** Clamp a negotiated per-km rate between the configured floor and ceiling. */
export function clampRate(rate: number, config: FareConfig = DEFAULT_FARE_CONFIG): number {
  if (!Number.isFinite(rate)) return config.suggestedMinRate;
  return Math.min(config.rateCeiling, Math.max(config.rateFloor, rate));
}

/** True if `rate` was outside floor/ceiling (would be clamped). */
export function isRateClamped(rate: number, config: FareConfig = DEFAULT_FARE_CONFIG): boolean {
  return !Number.isFinite(rate) || rate < config.rateFloor || rate > config.rateCeiling;
}

/**
 * Night surcharge window, local time. Handles windows that wrap midnight
 * (e.g. 22:00–06:00).
 */
export function isNightTime(at: Date, config: FareConfig = DEFAULT_FARE_CONFIG): boolean {
  const hour = at.getHours();
  const { nightStartHour, nightEndHour } = config;
  if (nightStartHour === nightEndHour) return false;
  if (nightStartHour < nightEndHour) {
    return hour >= nightStartHour && hour < nightEndHour;
  }
  // wraps past midnight
  return hour >= nightStartHour || hour < nightEndHour;
}

/** Midpoint of the suggested rate band, clamped to floor/ceiling. */
export function suggestedRate(config: FareConfig = DEFAULT_FARE_CONFIG): number {
  const mid = (config.suggestedMinRate + config.suggestedMaxRate) / 2;
  return clampRate(mid, config);
}

export function suggestedRateBand(config: FareConfig = DEFAULT_FARE_CONFIG): [number, number] {
  return [
    clampRate(config.suggestedMinRate, config),
    clampRate(config.suggestedMaxRate, config),
  ];
}

/**
 * README fare formula:
 *   final_fare = base_fare + (road_distance_km × agreed_per_km_rate) + night_surcharge
 * The agreed rate is clamped between floor and ceiling. Both sides see the
 * same breakdown. MetrePi never holds, transfers, or processes payments.
 */
export function calculateFare(
  distanceKm: number,
  agreedRate: number,
  config: FareConfig = DEFAULT_FARE_CONFIG,
  at: Date = new Date(),
): FareBreakdown {
  const safeDistance = Number.isFinite(distanceKm) && distanceKm > 0 ? distanceKm : 0;
  const clampedRate = clampRate(agreedRate, config);
  const rateClamped = isRateClamped(agreedRate, config);
  const baseFare = config.baseFare;
  const distanceFare = safeDistance * clampedRate;
  const nightApplied = isNightTime(at, config);
  const nightSurcharge = nightApplied ? config.nightSurcharge : 0;
  const total = baseFare + distanceFare + nightSurcharge;
  return {
    distanceKm: safeDistance,
    agreedRate: clampedRate,
    baseFare,
    distanceFare,
    nightSurcharge,
    total,
    currency: config.currency,
    rateClamped,
    nightApplied,
  };
}

/** Round money to 2 decimals for display (avoid float noise). */
export function money(n: number): string {
  return (Math.round((n + Number.EPSILON) * 100) / 100).toFixed(2);
}
