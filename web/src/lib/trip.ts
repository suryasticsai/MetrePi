import type { FareConfig, NegotiationEvent, Place, Trip } from './types';
import { clampRate } from './fare';
import { randomId } from './ids';
import { OFFER_TTL_MS, QR_TTL_MS } from './constants';
import { canAccept, canCounter } from './negotiation';

export function applyEvent(cur: Trip, e: NegotiationEvent, config: FareConfig): Trip {
  const n = { ...cur, negotiation: { ...cur.negotiation } };
  const neg = n.negotiation;
  const now = ('now' in e && e.now) ? e.now : Date.now();

  switch (e.type) {
    case 'CREATE_REQUEST':
      return { ...cur, negotiation: { state: 'REQUESTED', rounds: 0, offers: [] } };

    case 'GENERATE_QR': {
      if (neg.state !== 'REQUESTED') return cur;
      return {
        ...n,
        negotiation: { ...neg, state: 'QR_GENERATED', qrToken: e.token, qrExpiresAt: now + QR_TTL_MS },
      };
    }

    case 'DRIVER_JOIN': {
      if (neg.state !== 'QR_GENERATED') return cur;
      if (neg.qrExpiresAt && now >= neg.qrExpiresAt) {
        return { ...cur, negotiation: { ...neg, state: 'EXPIRED' } };
      }
      return { ...n, negotiation: { ...neg, state: 'DRIVER_JOINED' } };
    }

    case 'OFFER': {
      if (neg.state !== 'DRIVER_JOINED') return cur;
      const offer = {
        id: `off_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
        actor: e.actor,
        perKmRate: clampRate(e.perKmRate, config),
        createdAt: now,
        expiresAt: now + OFFER_TTL_MS,
      };
      return {
        ...n,
        negotiation: {
          ...neg,
          state: 'OFFERED',
          offers: [...neg.offers, offer],
          currentOffer: offer,
          rounds: neg.offers.length + 1,
        },
      };
    }

    case 'COUNTER': {
      if (!canCounter(neg, e.actor)) return cur;
      const offer = {
        id: `off_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
        actor: e.actor,
        perKmRate: clampRate(e.perKmRate, config),
        createdAt: now,
        expiresAt: now + OFFER_TTL_MS,
      };
      return {
        ...n,
        negotiation: {
          ...neg,
          state: e.actor === 'driver' ? 'COUNTERED' : 'OFFERED',
          offers: [...neg.offers, offer],
          currentOffer: offer,
          rounds: neg.offers.length + 1,
        },
      };
    }

    case 'ACCEPT': {
      if (!canAccept(neg, e.actor, ('now' in e && e.now) ? e.now : Date.now())) return cur;
      return {
        ...n,
        negotiation: {
          ...neg,
          state: 'AGREED',
          agreedRate: neg.currentOffer?.perKmRate,
          currentOffer: undefined,
        },
      };
    }

    case 'START_TRIP': {
      if (neg.state !== 'AGREED') return cur;
      return { ...n, negotiation: { ...neg, state: 'IN_PROGRESS' } };
    }

    case 'END_TRIP': {
      if (neg.state !== 'IN_PROGRESS') return cur;
      return { ...n, negotiation: { ...neg, state: 'COMPLETED' } };
    }

    case 'EXPIRE_QR': {
      if (neg.state !== 'QR_GENERATED') return cur;
      return { ...n, negotiation: { ...neg, state: 'EXPIRED' } };
    }

    case 'EXPIRE_OFFER': {
      if (neg.state !== 'OFFERED' && neg.state !== 'COUNTERED') return cur;
      return { ...n, negotiation: { ...neg, state: 'EXPIRED', currentOffer: undefined } };
    }

    default:
      return cur;
  }
}

export function createTrip(opts: {
  pickup: Place; drop: Place; distanceKm: number; routeGeometry?: number[][]; routeDurationSec?: number;
  routeAlternatives?: Trip['routeAlternatives'];
  perKmOffer: number; suggestedRate: number; emergencyContact?: string; config: FareConfig;
}): Trip {
  const now = Date.now();
  return {
    id: 'trip_' + randomId(8),
    qrToken: randomId(12),
    createdAt: now,
    expiresAt: now + QR_TTL_MS,
    pickup: opts.pickup,
    drop: opts.drop,
    distanceKm: opts.distanceKm,
    routeGeometry: opts.routeGeometry,
    routeDurationSec: opts.routeDurationSec,
    routeAlternatives: opts.routeAlternatives,
    suggestedRate: clampRate(opts.suggestedRate, opts.config),
    negotiation: { state: 'QR_GENERATED', rounds: 0, offers: [], qrToken: randomId(12), qrExpiresAt: now + QR_TTL_MS },
    pings: [],
    emergencyContact: opts.emergencyContact,
  };
}

export function openingOffer(trip: Trip, config: FareConfig): number {
  return clampRate(trip.suggestedRate || (config.suggestedMinRate + config.suggestedMaxRate) / 2, config);
}
