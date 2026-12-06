import { MAX_ROUNDS, OFFER_TTL_MS, QR_TTL_MS } from './constants';
import type { Negotiation, NegotiationEvent, NegotiationState, Offer, OfferActor } from './types';

let counter = 0;
function offerId(): string {
  counter += 1;
  return `off_${Date.now().toString(36)}_${counter.toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function initialNegotiation(): Negotiation {
  return { state: 'REQUESTED', rounds: 0, offers: [] };
}

const TERMINAL: ReadonlySet<NegotiationState> = new Set(['COMPLETED', 'EXPIRED', 'CANCELLED']);

export function isTerminal(state: NegotiationState): boolean {
  return TERMINAL.has(state);
}

/** Whose offer is currently on the table (if any). */
export function currentActor(neg: Negotiation): OfferActor | undefined {
  return neg.currentOffer?.actor;
}

/**
 * Can `actor` make another counter-offer right now?
 * Requires an offer on the table not made by `actor`, room within max rounds.
 */
export function canCounter(neg: Negotiation, actor: OfferActor): boolean {
  if (neg.state !== 'OFFERED' && neg.state !== 'COUNTERED') return false;
  if (neg.offers.length >= MAX_ROUNDS) return false;
  if (neg.currentOffer?.actor === actor) return false;
  return true;
}

/** Can `actor` accept the current offer? Only the side that didn't make it. */
export function canAccept(neg: Negotiation, actor: OfferActor, now = Date.now()): boolean {
  if (neg.state !== 'OFFERED' && neg.state !== 'COUNTERED') return false;
  if (!neg.currentOffer) return false;
  if (neg.currentOffer.actor === actor) return false;
  if (offerExpired(neg.currentOffer, now)) return false;
  return true;
}

export function offerExpired(offer: Offer, now: number): boolean {
  return now >= offer.expiresAt;
}

export function qrExpired(neg: Negotiation, now: number): boolean {
  return neg.qrExpiresAt !== undefined && now >= neg.qrExpiresAt;
}

/** Offers remaining within the max-rounds budget. */
export function roundsRemaining(neg: Negotiation): number {
  return Math.max(0, MAX_ROUNDS - neg.offers.length);
}

function pushOffer(neg: Negotiation, actor: OfferActor, perKmRate: number, now: number): Negotiation {
  const offer: Offer = { id: offerId(), actor, perKmRate, createdAt: now, expiresAt: now + OFFER_TTL_MS };
  return { ...neg, offers: [...neg.offers, offer], currentOffer: offer, rounds: neg.offers.length + 1 };
}

export interface ReducerDeps {
  clampRate: (r: number) => number;
}

const identityClamp: ReducerDeps = { clampRate: (r) => r };

/**
 * Pure reducer implementing the README state machine. Illegal transitions
 * are no-ops. Rate clamping is injected so fare policy stays out of here.
 *
 *   REQUESTED -> QR_GENERATED -> DRIVER_JOINED
 *   DRIVER_JOINED -> OFFERED (opening offer)
 *   OFFERED <-> COUNTERED   (counters; max 3 offers total; 60s each)
 *   OFFERED -> AGREED (driver accepts) | COUNTERED -> AGREED (passenger accepts)
 *   QR_GENERATED -> EXPIRED (5-min TTL)
 *   OFFERED/COUNTERED -> EXPIRED (60-sec timeout)
 *   (any live state) -> CANCELLED
 *   AGREED -> IN_PROGRESS -> COMPLETED
 */
export function negotiationReducer(
  neg: Negotiation,
  event: NegotiationEvent,
  deps: ReducerDeps = identityClamp,
): Negotiation {
  if (isTerminal(neg.state) && event.type !== 'CREATE_REQUEST') return neg;

  switch (event.type) {
    case 'CREATE_REQUEST':
      return initialNegotiation();

    case 'GENERATE_QR': {
      if (neg.state !== 'REQUESTED') return neg;
      const now = event.now ?? Date.now();
      return { ...neg, state: 'QR_GENERATED', qrToken: event.token, qrExpiresAt: now + QR_TTL_MS };
    }

    case 'DRIVER_JOIN': {
      if (neg.state !== 'QR_GENERATED') return neg;
      const now = event.now ?? Date.now();
      if (qrExpired(neg, now)) return { ...neg, state: 'EXPIRED' };
      return { ...neg, state: 'DRIVER_JOINED' };
    }

    case 'OFFER': {
      // Opening offer after a driver joins. Rate clamped to fare policy.
      if (neg.state !== 'DRIVER_JOINED') return neg;
      if (neg.offers.length >= MAX_ROUNDS) return neg;
      const now = event.now ?? Date.now();
      return { ...pushOffer(neg, event.actor, deps.clampRate(event.perKmRate), now), state: 'OFFERED' };
    }

    case 'COUNTER': {
      if (!canCounter(neg, event.actor)) return neg;
      const now = event.now ?? Date.now();
      const next = pushOffer(neg, event.actor, deps.clampRate(event.perKmRate), now);
      // README: driver counter -> COUNTERED; passenger re-counter -> OFFERED.
      return { ...next, state: event.actor === 'driver' ? 'COUNTERED' : 'OFFERED' };
    }

    case 'ACCEPT': {
      if (!canAccept(neg, event.actor, event.now ?? Date.now())) {
        // Expired current offer cannot be accepted.
        if ((neg.state === 'OFFERED' || neg.state === 'COUNTERED') && neg.currentOffer && offerExpired(neg.currentOffer, event.now ?? Date.now())) {
          return { ...neg, state: 'EXPIRED', currentOffer: undefined };
        }
        return neg;
      }
      return { ...neg, state: 'AGREED', agreedRate: neg.currentOffer?.perKmRate, currentOffer: undefined };
    }

    case 'CANCEL':
      if (neg.state === 'CANCELLED') return neg;
      return { ...neg, state: 'CANCELLED', currentOffer: undefined };

    case 'EXPIRE_QR':
      if (neg.state !== 'QR_GENERATED') return neg;
      return { ...neg, state: 'EXPIRED' };

    case 'EXPIRE_OFFER':
      if (neg.state !== 'OFFERED' && neg.state !== 'COUNTERED') return neg;
      return { ...neg, state: 'EXPIRED', currentOffer: undefined };

    case 'START_TRIP':
      if (neg.state !== 'AGREED') return neg;
      return { ...neg, state: 'IN_PROGRESS' };

    case 'END_TRIP':
      if (neg.state !== 'IN_PROGRESS') return neg;
      return { ...neg, state: 'COMPLETED' };

    default:
      return neg;
  }
}

export function applyNegotiationEvent(
  neg: Negotiation,
  event: NegotiationEvent,
  clampRateFn: (r: number) => number,
): Negotiation {
  return negotiationReducer(neg, event, { clampRate: clampRateFn });
}
