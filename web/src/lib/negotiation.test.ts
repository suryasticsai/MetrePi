import { describe, expect, it } from 'vitest';
import { MAX_ROUNDS, OFFER_TTL_MS, QR_TTL_MS } from './constants';
import {
  applyNegotiationEvent,
  canAccept,
  canCounter,
  initialNegotiation,
  isTerminal,
  roundsRemaining,
} from './negotiation';
import type { Negotiation } from './types';

const clamp = (r: number) => Math.min(30, Math.max(8, r));

function toOffered(now = 1000): Negotiation {
  let n = initialNegotiation();
  n = applyNegotiationEvent(n, { type: 'GENERATE_QR', token: 't', now }, clamp);
  n = applyNegotiationEvent(n, { type: 'DRIVER_JOIN', now }, clamp);
  n = applyNegotiationEvent(n, { type: 'OFFER', actor: 'passenger', perKmRate: 15, now }, clamp);
  return n;
}

describe('QR lifecycle', () => {
  it('REQUESTED -> QR_GENERATED with 5-min TTL', () => {
    const n = applyNegotiationEvent(initialNegotiation(), { type: 'GENERATE_QR', token: 'x', now: 0 }, clamp);
    expect(n.state).toBe('QR_GENERATED');
    expect(n.qrToken).toBe('x');
    expect(n.qrExpiresAt).toBe(QR_TTL_MS);
  });
  it('DRIVER_JOIN after TTL -> EXPIRED', () => {
    const n = applyNegotiationEvent(initialNegotiation(), { type: 'GENERATE_QR', token: 'x', now: 0 }, clamp);
    const joined = applyNegotiationEvent(n, { type: 'DRIVER_JOIN', now: QR_TTL_MS + 1 }, clamp);
    expect(joined.state).toBe('EXPIRED');
  });
  it('QR_GENERATED -> EXPIRED via EXPIRE_QR', () => {
    const n = applyNegotiationEvent(initialNegotiation(), { type: 'GENERATE_QR', token: 'x', now: 0 }, clamp);
    expect(applyNegotiationEvent(n, { type: 'EXPIRE_QR', now: 1 }, clamp).state).toBe('EXPIRED');
  });
});

describe('offers + 60s timeout', () => {
  it('opening OFFER -> OFFERED, offer expires in 60s', () => {
    const n = toOffered(1000);
    expect(n.state).toBe('OFFERED');
    expect(n.currentOffer?.expiresAt).toBe(1000 + OFFER_TTL_MS);
  });
  it('driver COUNTER -> COUNTERED', () => {
    const n = applyNegotiationEvent(toOffered(), { type: 'COUNTER', actor: 'driver', perKmRate: 17, now: 1100 }, clamp);
    expect(n.state).toBe('COUNTERED');
    expect(n.currentOffer?.actor).toBe('driver');
  });
  it('passenger re-counter -> OFFERED', () => {
    let n = applyNegotiationEvent(toOffered(), { type: 'COUNTER', actor: 'driver', perKmRate: 17, now: 1100 }, clamp);
    n = applyNegotiationEvent(n, { type: 'COUNTER', actor: 'passenger', perKmRate: 16, now: 1200 }, clamp);
    expect(n.state).toBe('OFFERED');
  });
  it('EXPIRE_OFFER -> EXPIRED', () => {
    const n = applyNegotiationEvent(toOffered(), { type: 'EXPIRE_OFFER', now: 999999 }, clamp);
    expect(n.state).toBe('EXPIRED');
  });
  it('cannot accept own offer', () => {
    expect(canAccept(toOffered(), 'passenger', 1000)).toBe(false);
    expect(canAccept(toOffered(), 'driver', 1000)).toBe(true);
  });
  it('cannot accept expired offer', () => {
    const n = toOffered(1000);
    expect(canAccept(n, 'driver', 1000 + OFFER_TTL_MS + 1)).toBe(false);
  });
});

describe('max 3 rounds', () => {
  it('roundsRemaining counts down', () => {
    expect(roundsRemaining(toOffered())).toBe(MAX_ROUNDS - 1);
  });
  it('no counter once 3 offers made', () => {
    let n = toOffered(1000); // offer 1
    n = applyNegotiationEvent(n, { type: 'COUNTER', actor: 'driver', perKmRate: 17, now: 1100 }, clamp); // offer 2
    n = applyNegotiationEvent(n, { type: 'COUNTER', actor: 'passenger', perKmRate: 16, now: 1200 }, clamp); // offer 3
    expect(n.offers.length).toBe(MAX_ROUNDS);
    expect(canCounter(n, 'driver')).toBe(false);
    // but can still accept what's on the table
    expect(canAccept(n, 'driver', 1300)).toBe(true);
    const countered = applyNegotiationEvent(n, { type: 'COUNTER', actor: 'driver', perKmRate: 18, now: 1300 }, clamp);
    expect(countered.offers.length).toBe(MAX_ROUNDS); // no-op
  });
});

describe('accept + trip lifecycle', () => {
  it('driver accepts -> AGREED -> IN_PROGRESS -> COMPLETED', () => {
    let n = applyNegotiationEvent(toOffered(), { type: 'ACCEPT', actor: 'driver', now: 1500 }, clamp);
    expect(n.state).toBe('AGREED');
    expect(n.agreedRate).toBe(15);
    n = applyNegotiationEvent(n, { type: 'START_TRIP', now: 1600 }, clamp);
    expect(n.state).toBe('IN_PROGRESS');
    n = applyNegotiationEvent(n, { type: 'END_TRIP', now: 9999 }, clamp);
    expect(n.state).toBe('COMPLETED');
    expect(isTerminal(n.state)).toBe(true);
  });
  it('passenger accepts driver counter', () => {
    let n = applyNegotiationEvent(toOffered(), { type: 'COUNTER', actor: 'driver', perKmRate: 17, now: 1100 }, clamp);
    n = applyNegotiationEvent(n, { type: 'ACCEPT', actor: 'passenger', now: 1200 }, clamp);
    expect(n.state).toBe('AGREED');
    expect(n.agreedRate).toBe(17);
  });
  it('CANCEL from any live state', () => {
    expect(applyNegotiationEvent(toOffered(), { type: 'CANCEL', now: 1 }, clamp).state).toBe('CANCELLED');
  });
  it('terminal states ignore further events', () => {
    const done = applyNegotiationEvent(toOffered(), { type: 'CANCEL', now: 1 }, clamp);
    expect(applyNegotiationEvent(done, { type: 'OFFER', actor: 'driver', perKmRate: 5, now: 2 }, clamp).state).toBe('CANCELLED');
  });
  it('agreed rate clamped', () => {
    const n = applyNegotiationEvent(toOffered(), { type: 'ACCEPT', actor: 'driver', now: 1500 }, clamp);
    expect(n.agreedRate).toBe(15);
  });
});

describe('rate clamping injected', () => {
  it('clamps offer rates', () => {
    const n = applyNegotiationEvent(toOffered(), { type: 'COUNTER', actor: 'driver', perKmRate: 999, now: 1100 }, clamp);
    expect(n.currentOffer?.perKmRate).toBe(30);
  });
});
