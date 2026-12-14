import type { FareConfig } from './types';

export const DEFAULT_FARE_CONFIG: FareConfig = {
  baseFare: 20,
  rateFloor: 8,
  rateCeiling: 30,
  nightSurcharge: 10,
  nightStartHour: 22,
  nightEndHour: 6,
  suggestedMinRate: 12,
  suggestedMaxRate: 25,
  currency: 'INR',
};

/**
 * Brand logo with a cache-busting version token (first 8 of the logo's
 * SHA-256). Bump when the logo file changes so browsers/PWA/CDNs stop
 * serving the old cached image under the same filename.
 */
export const LOGO_VERSION = 'b95b9200';
export const LOGO_SRC = `./metrepi-logo.png?v=${LOGO_VERSION}`;

/** Falaknuma, Hyderabad — default map centre before GPS resolves. */
export const DEFAULT_CENTER = { lat: 17.3299, lng: 78.467 };
export const DEFAULT_CITY_LABEL = 'Falaknuma, Hyderabad';

/** Negotiation is unlimited: counter offers never run out (and never expire). */
export const MAX_ROUNDS = Number.POSITIVE_INFINITY;
export const OFFER_TTL_MS = 60_000;
export const QR_TTL_MS = 5 * 60_000;

export const OSRM_BASE_URL = 'https://router.project-osrm.org';
export const NOMINATIM_BASE_URL = 'https://nominatim.openstreetmap.org';
export const OSM_TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
export const OSM_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';

export const PEERJS_HOST = '0.peerjs.com';
export const PEERJS_PORT = 443;
export const PEERJS_SECURE = true;
export const PEERJS_PATH = '/';

export const SOS_NUMBER = '112';
export const APP_NAME = 'MetrePi';
export const APP_TAGLINE = 'One commitment for your ride, let\'s put on meter for every ride.';

export const STORAGE_KEYS = {
  trip: 'metrepi.trip',
  driver: 'metrepi.driver',
  passengerName: 'metrepi.passengerName',
  emergencyContact: 'metrepi.emergencyContact',
  history: 'metrepi.history',
  fareConfig: 'metrepi.fareConfig',
} as const;
