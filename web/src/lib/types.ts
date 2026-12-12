export type Role = 'passenger' | 'driver' | 'admin';

export type LatLng = { lat: number; lng: number };

export type Currency = 'INR';

export interface FareConfig {
  baseFare: number;
  rateFloor: number;
  rateCeiling: number;
  nightSurcharge: number;
  nightStartHour: number;
  nightEndHour: number;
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
  rateClamped: boolean;
  nightApplied: boolean;
}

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
  rounds: number;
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

export interface Trip {
  id: string;
  /** Google Sheets ride id when this trip also exists on the backend. */
  backendId?: string;
  qrToken: string;
  createdAt: number;
  expiresAt: number;
  pickup: Place;
  drop: Place;
  distanceKm: number;
  routeGeometry?: number[][];
  routeDurationSec?: number;
  /** Alternative routes (driver/passenger can switch the green line to a shortcut). */
  routeAlternatives?: Array<{ distanceKm: number; durationSec?: number; geometry?: number[][]; label?: string }>;
  suggestedRate: number;
  agreedRate?: number;
  negotiation: Negotiation;
  driver?: DriverProfile;
  peerId?: string;
  startedAt?: number;
  endedAt?: number;
  trackedDistanceKm?: number;
  pings: TripPing[];
  finalFare?: FareBreakdown;
  /** Passenger rating of the driver after the trip (1-5). */
  driverRating?: number;
  emergencyContact?: string;
}

export interface TripPing extends LatLng {
  ts: number;
  accuracy?: number;
}

export interface TripInvite {
  v: 1;
  tripId: string;
  backendId?: string;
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

export type PeerMessage =
  | { type: 'hello'; role: Role; name?: string; tripId: string }
  | { type: 'offer'; perKmRate: number; round: number; tripId: string }
  | { type: 'counter'; perKmRate: number; round: number; tripId: string }
  | { type: 'accept'; perKmRate: number; tripId: string }
  | { type: 'cancel'; tripId: string; reason?: string }
  | { type: 'start'; tripId: string; ts: number }
  | { type: 'location'; tripId: string; lat: number; lng: number; ts: number; accuracy?: number }
  | { type: 'end'; tripId: string; ts: number }
  | { type: 'sos'; tripId: string; ts: number; lat?: number; lng?: number }
  | { type: 'chat'; tripId: string; role: Role; name: string; text: string; ts: number; id?: string }
  | { type: 'route'; tripId: string; distanceKm: number; geometry?: number[][]; durationSec?: number }
  | { type: 'startRequest'; tripId: string; otp: string }
  | { type: 'startError'; tripId: string; reason: string };

export interface DriverProfile {
  name: string;
  phoneMasked?: string;
  vehicleNo: string;
  vehicleModel?: string;
  vehicleType?: string;
  mileage?: string;
  route?: string;
  licenceNo: string;
  upiId?: string;
  rating?: number;
  kycStatus: 'captured' | 'unverified' | 'verified';
  photoUrl?: string;
  licenseUrl?: string;
  idUrl?: string;
  vehicleUrl?: string;
}

export interface AccountUser {
  id: string;
  name: string;
  phone: string;
  email: string;
  role: 'passenger' | 'driver' | 'admin';
  status: string;
  preferredRate?: number;
  upiId?: string;
}

export interface Place extends LatLng {
  label: string;
}
