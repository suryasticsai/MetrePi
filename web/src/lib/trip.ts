import { DEFAULT_FARE_CONFIG, QR_TTL_MS } from './constants';
import { clampRate, suggestedRate } from './fare';
import { randomId } from './ids';
import { applyNegotiationEvent, initialNegotiation } from './negotiation';
import type { FareConfig, NegotiationEvent, Place, Trip } from './types';

export interface CreateTripOptions {
  pickup: Place;
  drop: Place;
  distanceKm: number;
  routeGeometry?: number[][];
  routeDurationSec?: number;
  suggestedRate?: number;
  perKmOffer?: number;
  emergencyContact?: string;
  config?: FareConfig;
}

/** Create a fresh ride request with a random, single-use QR token. */
export function createTrip(opts: CreateTripOptions): Trip {
  const config = opts.config ?? DEFAULT_FARE_CONFIG;
  const now = Date.now();
  const id = randomId(12);
  const qrToken = randomId(16);
  const suggested = clampRate(opts.suggestedRate ?? suggestedRate(config), config);
  const offer = clampRate(opts.perKmOffer ?? suggested, config);
  const trip: Trip = {
    id,
    qrToken,
    createdAt: now,
    expiresAt: now + QR_TTL_MS,
    pickup: opts.pickup,
    drop: opts.drop,
    distanceKm: opts.distanceKm,
    routeGeometry: opts.routeGeometry,
    routeDurationSec: opts.routeDurationSec,
    suggestedRate: suggested,
    negotiation: initialNegotiation(),
    pings: [],
    emergencyContact: opts.emergencyContact,
  };
  // REQUESTED -> QR_GENERATED
  let neg = applyNegotiationEvent(trip.negotiation, { type: 'CREATE_REQUEST' }, (r) => clampRate(r, config));
  neg = applyNegotiationEvent(neg, { type: 'GENERATE_QR', token: qrToken, now }, (r) => clampRate(r, config));
  trip.negotiation = neg;
  trip.agreedRate = undefined;
  // stash the intended opening offer so caller can fire OFFER after driver joins
  trip.suggestedRate = suggested;
  (trip as Trip & { _openingOffer?: number })._openingOffer = offer;
  return trip;
}

/** Opening offer the passenger will present once a driver joins. */
export function openingOffer(trip: Trip, config: FareConfig = DEFAULT_FARE_CONFIG): number {
  const stashed = (trip as Trip & { _openingOffer?: number })._openingOffer;
  return clampRate(stashed ?? trip.suggestedRate, config);
}

/** Apply a negotiation event with fare clamping; syncs agreedRate. */
export function applyEvent(trip: Trip, event: NegotiationEvent, config: FareConfig = DEFAULT_FARE_CONFIG): Trip {
  const negotiation = applyNegotiationEvent(trip.negotiation, event, (r) => clampRate(r, config));
  return {
    ...trip,
    negotiation,
    agreedRate: negotiation.agreedRate ?? trip.agreedRate,
  };
}
