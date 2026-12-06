import type { FareConfig } from './types';

/**
 * Fare configuration. MetrePi is NOT a fare-setting service — the README is
 * explicit that auto fares are regulated in many Indian states. These are
 * sensible defaults so the app runs out of the box; clamp bounds exist so
 * negotiated rates cannot go wild, and per-city overrides are a Phase-2 item.
 */
export const DEFAULT_FARE_CONFIG: FareConfig = {
  baseFare: 20,
  rateFloor: 8,
  rateCeiling: 30,
  nightSurcharge: 10,
  nightStartHour: 22,
  nightEndHour: 6,
  suggestedMinRate: 12,
  suggestedMaxRate: 18,
  currency: 'INR',
};

/** Negotiation rules straight from the README. */
export const MAX_ROUNDS = 3;
export const OFFER_TTL_MS = 60_000;
export const QR_TTL_MS = 5 * 60_000;

/** Public, free, no-key services used because github.io cannot host a backend. */
export const OSRM_BASE_URL = 'https://router.project-osrm.org';
export const NOMINATIM_BASE_URL = 'https://nominatim.openstreetmap.org';
export const OSM_TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
export const OSM_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';

/** PeerJS public signaling broker (no account/key). P2P data is direct. */
export const PEERJS_HOST = '0.peerjs.com';
export const PEERJS_PORT = 443;
export const PEERJS_SECURE = true;
export const PEERJS_PATH = '/';

export const SOS_NUMBER = '112';
export const APP_NAME = 'MetrePi';
export const APP_TAGLINE = "One commitment for your ride, let's put on meter for every ride.";

export const STORAGE_KEYS = {
  trip: 'metrepi.trip',
  driver: 'metrepi.driver',
  passengerName: 'metrepi.passengerName',
  emergencyContact: 'metrepi.emergencyContact',
  history: 'metrepi.history',
  fareConfig: 'metrepi.fareConfig',
} as const;
