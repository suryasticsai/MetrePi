/** Client for the MetrePi Apps Script backend (same Web App as the app/ build). */
import type { Role } from './types';

export interface AccountUser {
  id: string;
  name: string;
  phone: string;
  email: string;
  role: 'user' | 'driver' | 'admin';
  status: string;
  preferredRate?: number;
  upiId?: string;
}

export interface DriverRecord {
  id: string;
  userId?: string;
  name: string;
  phone?: string;
  email?: string;
  vehicleNo: string;
  vehicleModel?: string;
  vehicleType?: string;
  licenseNo: string;
  licenceNo?: string;
  idProofType?: string;
  idProofNo?: string;
  route?: string;
  mileage?: string;
  preferredRate?: number;
  upiId?: string;
  status: string;
  photoUrl?: string;
  licenseUrl?: string;
  idUrl?: string;
  vehicleUrl?: string;
}

export interface BackendRideRecord {
  id: string;
  passengerId?: string;
  passengerName?: string;
  passengerPhone?: string;
  driverId?: string;
  driverName?: string;
  from?: string;
  to?: string;
  fromLat?: number | string;
  fromLng?: number | string;
  toLat?: number | string;
  toLng?: number | string;
  km?: number | string;
  etaMin?: number | string;
  rate?: number | string;
  fare?: number | string;
  status?: string;
  mode?: string;
  createdAt?: number | string;
  expiresAt?: number | string;
  agreedRate?: number | string;
  startAt?: number | string;
  endAt?: number | string;
  actualKm?: number | string;
  finalFare?: number | string;
  qrToken?: string;
}

export interface BackendNotification {
  id: string;
  at: number;
  target: string;
  title: string;
  body: string;
  from?: string;
  read?: boolean | string;
  rideId?: string;
}

/** Public presence entry (no phone/email ever leaves the backend). */
export interface PresenceEntry {
  userId: string;
  driverId?: string;
  name: string;
  role: 'driver' | 'passenger' | 'admin';
  lat: number;
  lng: number;
  vehicleNo?: string;
  vehicleType?: string;
  preferredRate?: number | string;
  photoUrl?: string;
  updatedAt: number;
}

/** A crowd report for a bus: a suggested route number or an occupancy level. */
export interface CrowdReportRecord {
  id: string;
  reg: string;
  route?: string;
  occ?: string;
  lat?: number | string;
  lon?: number | string;
  role?: string;
  busType?: string;
  weight?: number;
  at: number;
}

export interface ServiceRecord {
  id: string;
  ownerId?: string;
  ownerName?: string;
  name: string;
  category?: string;
  phone?: string;
  upiId?: string;
  area?: string;
  lat: number;
  lon: number;
  note?: string;
  rating?: number;
  indicators?: string;
  createdAt?: number;
  mine?: boolean;
}

export interface ServiceChatRecord {
  id: string;
  serviceId: string;
  fromId: string;
  fromName: string;
  text: string;
  at: number;
}

export interface ServiceBookingRecord {
  id: string;
  serviceId: string;
  serviceName: string;
  ownerId: string;
  userId: string;
  userName?: string;
  status: string;
  note?: string;
  amount?: number | string;
  upiLink?: string;
  createdAt: number;
  updatedAt?: number;
}

interface BackendPayload { ok?: boolean; data?: unknown; error?: string }
declare global { interface Window { MP_BACKEND_URL?: string; MP_RAILRADAR_KEY?: string } }

const URL_KEY = 'mp2.backendUrl';
const TOKEN_KEY = 'mp2.token';
const USER_KEY = 'mp2.user';

export function backendUrl(): string {
  return ((window.MP_BACKEND_URL || '').trim() || (localStorage.getItem(URL_KEY) || '').trim());
}
export function isConfigured(): boolean { return !!backendUrl(); }
export function getToken(): string { return localStorage.getItem(TOKEN_KEY) || ''; }
export function setToken(t: string): void { if (t) localStorage.setItem(TOKEN_KEY, t); else localStorage.removeItem(TOKEN_KEY); }
export function getUser(): AccountUser | null { try { return JSON.parse(localStorage.getItem(USER_KEY) || 'null') as AccountUser | null; } catch { return null; } }
export function setUser(u: AccountUser | null): void { if (u) localStorage.setItem(USER_KEY, JSON.stringify(u)); else localStorage.removeItem(USER_KEY); }
export function logout(): void { setToken(''); setUser(null); }

export async function call<T = unknown>(action: string, payload?: unknown, params?: Record<string, string | number>): Promise<T> {
  const base = backendUrl();
  if (!base) throw new Error('Backend URL not configured');
  const q = new URLSearchParams({ action });
  Object.entries(params || {}).forEach(([k, v]) => q.set(k, String(v)));
  const token = getToken();
  if (token) q.set('token', token);
  // Small payloads travel as a GET `data=` query param: POST bodies can be
  // lost across the Apps Script redirect in some browsers (empty email/PIN
  // errors). The backend parses `data` in both doGet and doPost. Large
  // payloads (file uploads) still POST as before.
  const body = payload ? JSON.stringify(payload) : '';
  const viaQuery = !!payload && body.length <= 6000;
  if (viaQuery) q.set('data', body);
  const init: RequestInit = { method: payload && !viaQuery ? 'POST' : 'GET' };
  if (payload && !viaQuery) {
    init.headers = { 'Content-Type': 'text/plain;charset=utf-8' };
    init.body = body;
  }
  let text = '';
  try {
    const res = await fetch(`${base}${base.includes('?') ? '&' : '?'}${q.toString()}`, init);
    text = await res.text();
  } catch {
    throw new Error('Cannot reach backend. Check your connection.');
  }
  let json: BackendPayload;
  try { json = JSON.parse(text) as BackendPayload; } catch { throw new Error('Backend returned an invalid response'); }
  if (json.ok === false) throw new Error(json.error || 'Backend error');
  return json.data as T;
}

export const api = {
  ping: () => call<{ now: number }>('ping'),
  sendOtp: (p: { email?: string; phone?: string; purpose?: string }) => call<{ devCode?: string }>('sendOtp', p),
  verifyOtp: (p: { email?: string; phone?: string; code: string }) => call<{ token: string; user: AccountUser; driver?: DriverRecord }>('verifyOtp', p),
  registerWithOtp: (p: { name: string; phone: string; email: string; pin: string; pinConfirm: string; code: string; intent?: string }) => call<{ token: string; user: AccountUser; driver?: DriverRecord }>('registerWithOtp', p),
  loginWithPin: (phone: string, pin: string) => call<{ token: string; user: AccountUser; driver?: DriverRecord }>('loginWithPin', { phone, pin }),
  me: () => call<{ user: AccountUser; driver?: DriverRecord }>('me'),
  registerUser: (p: { name?: string; upiId?: string; preferredRate?: number }) => call<AccountUser>('registerUser', p),
  registerDriver: (p: Record<string, unknown>) => call<DriverRecord>('registerDriver', p),
  uploadFile: (file: File) => new Promise<{ fileId: string; url: string; name: string }>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const raw = String(reader.result || '');
      const data = raw.includes(',') ? raw.split(',')[1] : raw;
      call('uploadFile', { name: file.name, mime: file.type || 'application/octet-stream', data }).then((r) => resolve(r as { fileId: string; url: string; name: string })).catch(reject);
    };
    reader.onerror = () => reject(new Error('Could not read file'));
    reader.readAsDataURL(file);
  }),
  listDrivers: () => call<DriverRecord[]>('listDrivers'),
  getPublicDriver: (driverId: string) => call<DriverRecord>('getPublicDriver', undefined, { driverId }),
  createRide: (p: Record<string, unknown>) => call<{ id: string; qrToken: string; expiresAt: number }>('createRide', p),
  listRides: (phone?: string) => call<BackendRideRecord[]>('listRides', undefined, { phone: phone || getUser()?.phone || localStorage.getItem('mp2.phone') || '' }),
  listOpenRides: () => call<BackendRideRecord[]>('listOpenRides'),
  deleteRide: (rideId: string, qrToken?: string) => call<{ deleted: boolean }>('deleteRide', { rideId, qrToken }),
  getRide: (id: string, qrToken?: string) => call<{ ride: BackendRideRecord; offers: Record<string, unknown>[]; driver?: DriverRecord }>('getRide', undefined, qrToken ? { id, qrToken } : { id }),
  sendOffer: (rideId: string, rate: number, kind: string, qrToken?: string) => call('sendOffer', { rideId, rate, kind, qrToken }),
  getRideOffers: (rideId: string) => call<Record<string, unknown>[]>('getRideOffers', undefined, { rideId }),
  startTrip: (rideId: string, otp?: string) => call('startTrip', { rideId, otp }),
  endTrip: (rideId: string, km?: number) => call('endTrip', { rideId, km }),
  getStartOtp: (rideId: string, qrToken: string) => call<{ otp: string; expiresAt: number; status: string }>('getStartOtp', undefined, { rideId, qrToken }),
  sendMessage: (p: { rideId: string; text: string; by: Role | string; name: string; id?: string }) => call('sendMessage', p),
  listMessages: (rideId: string) => call<Array<{ id?: string; at: number; by: string; name: string; text: string }>>('listMessages', undefined, { rideId }),
  logEvent: (kind: string, p: Record<string, unknown> = {}) => call('appendEvent', { kind, ...p }),
  listNotifications: () => call<BackendNotification[]>('listNotifications'),
  savePresence: (p: { lat: number; lng: number }) => call('savePresence', p),
  listPresence: () => call<PresenceEntry[]>('listPresence'),
  saveCrowdReport: (p: { id: string; reg: string; route?: string; occ?: string; lat?: number; lon?: number; role?: string; busType?: string }) => call<{ ok: boolean; id: string }>('saveCrowdReport', p),
  listCrowdReports: (since?: number) => call<CrowdReportRecord[]>('listCrowdReports', undefined, since ? { since } : undefined),
  listServices: (q?: string) => call<ServiceRecord[]>('listServices', undefined, q ? { q } : undefined),
  saveService: (p: { name: string; category?: string; phone?: string; upiId?: string; area?: string; lat?: number; lon?: number; note?: string; indicators?: string }) => call<ServiceRecord>('saveService', p),
  deleteService: (id: string) => call<{ ok: boolean }>('deleteService', { id }),
  listServiceMessages: (serviceId: string) => call<ServiceChatRecord[]>('listServiceMessages', undefined, { serviceId }),
  sendServiceMessage: (p: { serviceId: string; text: string }) => call<ServiceChatRecord>('sendServiceMessage', p),
  createServiceBooking: (p: { serviceId: string; amount?: number; note?: string }) => call<ServiceBookingRecord>('createServiceBooking', p),
  listServiceBookings: () => call<ServiceBookingRecord[]>('listServiceBookings'),
  updateServiceBooking: (p: { id: string; status: string }) => call<ServiceBookingRecord>('updateServiceBooking', p),
  pingDriver: (p: { driverId: string; rideId?: string; from?: string; to?: string; km?: number; rate?: number }) => call<{ ok: boolean; id?: string }>('pingDriver', p),
  emailReceipt: (p: Record<string, unknown>) => call<{ sent: boolean; email?: string }>('emailReceipt', p),
  saveLocation: (p: { rideId: string; lat: number; lng: number; ts?: number; qrToken?: string }) => call('saveLocation', p),
  getLocations: (rideId: string) => call<Array<{ lat: number; lng: number; ts: number }>>('getLocations', undefined, { rideId }),
  adminListDrivers: () => call<DriverRecord[]>('adminListDrivers'),
  adminApprove: (id: string, approve: boolean) => call('adminApprove', { id, approve }),
  adminStats: () => call<Record<string, number>>('adminStats'),
  adminNotify: (p: { title: string; body: string; target: string }) => call('adminNotify', p),
  upiLink: (payee: string, amount: number, name?: string) => call<{ upi: string }>('upiLink', undefined, { payee, amount, name: name || 'Driver' }),
};
