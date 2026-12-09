/** Shared domain types for MetrePi. */

export type Role = 'passenger' | 'driver';

export interface LatLng {
  lat: number;
  lng: number;
}

export interface Place extends LatLng {
  /** Human-readable label, e.g. an address or place name. */
  label: string;
}

export type Currency = 'INR';

export interface FareConfig {
  /** Flat per-trip base fare. */
  baseFare: number;
  /** Minimum allowed per-km rate (clamped). */
  rateFloor: number;
  /** Maximum allowed per-km rate (clamped). */
  rateCeiling: number;
  /** Optional night surcharge added once per trip. */
  nightSurcharge: number;
  /** Local hour (0-23) when night surcharge starts. */
  nightStartHour: number;
  /** Local hour (0-23) when night surcharge ends. */
  nightEndHour: number;
  /** Suggested rate band shown before negotiation. */
  suggestedMinRate: number;
  suggestedMaxRate: number;
  currency: Currency;
}

export interface FareBreakdown {
  distanceKm: number;
  agreedRate: number;
  baseFare: number;
  distanceFare: number;
  nightSurcharge: number;
  total: number;
  currency: Currency;
  /** True if the requested rate was outside floor/ceiling and got clamped. */
  rateClamped: boolean;
  nightApplied: boolean;
}

// ---------------------------------------------------------------------------
// Negotiation (mirrors README "Negotiation State Machine")
// ---------------------------------------------------------------------------

export type NegotiationState =
  | 'REQUESTED'
  | 'QR_GENERATED'
  | 'DRIVER_JOINED'
  | 'OFFERED'
  | 'COUNTERED'
  | 'AGREED'
  | 'IN_PROGRESS'
  | 'COMPLETED'
  | 'EXPIRED'
  | 'CANCELLED';

export type OfferActor = Role;

export interface Offer {
  id: string;
  actor: OfferActor;
  perKmRate: number;
  createdAt: number;
  expiresAt: number;
}

export interface Negotiation {
  state: NegotiationState;
  /** Number of completed offer→counter exchanges (rounds). */
  rounds: number;
  /** Every offer/counter in order, for audit. */
  offers: Offer[];
  currentOffer?: Offer;
  agreedRate?: number;
  qrToken?: string;
  qrExpiresAt?: number;
}

export type NegotiationEvent =
  | { type: 'CREATE_REQUEST' }
  | { type: 'GENERATE_QR'; token: string; now?: number }
  | { type: 'DRIVER_JOIN'; now?: number }
  | { type: 'OFFER'; actor: OfferActor; perKmRate: number; now?: number }
  | { type: 'COUNTER'; actor: OfferActor; perKmRate: number; now?: number }
  | { type: 'ACCEPT'; actor: OfferActor; now?: number }
  | { type: 'CANCEL'; now?: number }
  | { type: 'EXPIRE_QR'; now?: number }
  | { type: 'EXPIRE_OFFER'; now?: number }
  | { type: 'START_TRIP'; now?: number }
  | { type: 'END_TRIP'; now?: number };

// ---------------------------------------------------------------------------
// Trip
// ---------------------------------------------------------------------------

export type TripStatus = NegotiationState;

export interface DriverProfile {
  name: string;
  phoneMasked?: string;
  vehicleReg: string;
  vehicleModel?: string;
  licenceNo?: string;
  upiId?: string;
  rating?: number;
  /** KYC is verified by the operator in production; captured here, not verified. */
  kycStatus: 'captured' | 'unverified' | 'verified';
}

export interface Trip {
  id: string;
  /** Random single-use token; not phone number or vehicle number. */
  qrToken: string;
  createdAt: number;
  expiresAt: number;
  pickup: Place;
  drop: Place;
  /** Routed road distance estimate in km. */
  distanceKm: number;
  /** Route geometry (GeoJSON LineString coordinates [lng,lat][]), if available. */
  routeGeometry?: number[][];
  routeDurationSec?: number;
  suggestedRate: number;
  agreedRate?: number;
  negotiation: Negotiation;
  driver?: DriverProfile;
  /** PeerJS random session id for P2P realtime (never phone/reg number). */
  peerId?: string;
  startedAt?: number;
  endedAt?: number;
  /** Distance accumulated from live GPS pings during the trip, km. */
  trackedDistanceKm?: number;
  /** GPS pings recorded during trip. */
  pings: TripPing[];
  finalFare?: FareBreakdown;
  /** Passenger rating of the driver after the trip (1-5). */
  driverRating?: number;
  /** Family/emergency contact for trip sharing + SOS. */
  emergencyContact?: string;
}

export interface TripPing extends LatLng {
  ts: number;
  accuracy?: number;
}

/** Payload encoded in the single-use QR / shareable link. */
export interface TripInvite {
  v: 1;
  tripId: string;
  qrToken: string;
  peerId?: string;
  pickup: Place;
  drop: Place;
  distanceKm: number;
  perKmRate: number;
  suggestedRate: number;
  createdAt: number;
  expiresAt: number;
  routeGeometry?: number[][];
  routeDurationSec?: number;
}

// ---------------------------------------------------------------------------
// Realtime (PeerJS) protocol
// ---------------------------------------------------------------------------

export type PeerMessage =
  | { type: 'hello'; role: Role; name?: string; tripId: string }
  | { type: 'offer'; perKmRate: number; round: number; tripId: string }
  | { type: 'counter'; perKmRate: number; round: number; tripId: string }
  | { type: 'accept'; perKmRate: number; tripId: string }
  | { type: 'cancel'; tripId: string; reason?: string }
  | { type: 'start'; tripId: string; ts: number }
  | { type: 'startRequest'; tripId: string; otp: string }
  | { type: 'startError'; tripId: string; reason: string }
  | { type: 'location'; tripId: string; lat: number; lng: number; ts: number; accuracy?: number }
  | { type: 'end'; tripId: string; ts: number }
  | { type: 'sos'; tripId: string; ts: number; lat?: number; lng?: number }
  | { type: 'ping'; tripId: string }
  | { type: 'chat'; tripId: string; role: Role; name: string; text: string; ts: number };
