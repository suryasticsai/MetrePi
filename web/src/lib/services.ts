/* Local-first nearby services directory + chat threads.
 * Providers and conversations live on this device, and sync through the
 * MetrePi backend when it is configured (real two-way chat + bookings). */

import { api, isConfigured, getToken, getUser } from './api';
import { distanceM } from './busMap';

export type ServiceCategory = 'maid' | 'meat' | 'grocery' | 'electrician' | 'plumber' | 'laundry' | 'pharmacy' | 'other';

export interface ServiceProvider {
  id: string;
  name: string;
  category: ServiceCategory;
  phone?: string;
  area: string;
  lat: number;
  lon: number;
  note: string;
  rating: number;
  createdAt: number;
  /** Extra facts shown as chips: "Open now", "Home delivery", "24x7"... */
  indicators?: string[];
  /** Where the listing came from. */
  source?: 'local' | 'backend' | 'osm';
  ownerId?: string;
  upiId?: string;
}

export interface ServiceMessage {
  id: string;
  from: 'me' | 'provider';
  text: string;
  at: number;
  fromName?: string;
}

export interface ServiceBooking {
  id: string;
  serviceName: string;
  status: string;
  amount?: number;
  upiLink?: string;
  createdAt: number;
  ownerId: string;
  userId: string;
}

export const SERVICE_CATEGORIES: Array<{ id: ServiceCategory; label: string; color: string }> = [
  { id: 'grocery', label: 'General store', color: '#0b6b3a' },
  { id: 'maid', label: 'Maid / home help', color: '#8250df' },
  { id: 'meat', label: 'Meat shop', color: '#cf222e' },
  { id: 'electrician', label: 'Electrician', color: '#f59e0b' },
  { id: 'plumber', label: 'Plumber', color: '#0969da' },
  { id: 'laundry', label: 'Laundry', color: '#12b3c7' },
  { id: 'pharmacy', label: 'Pharmacy', color: '#16a34a' },
  { id: 'other', label: 'Other', color: '#6b7280' },
];

const GLYPH_PATHS: Record<ServiceCategory, string> = {
  grocery: '<circle cx="9" cy="20" r="1.5"/><circle cx="18" cy="20" r="1.5"/><path d="M2 3h3l2.6 12.4A2 2 0 0 0 9.6 17H19a2 2 0 0 0 2-1.6L22 8H6"/>',
  maid: '<path d="M6 21l6-9M12 12l4-6M16 6l2-2M4 21h4"/>',
  meat: '<path d="M8 8a5 5 0 1 1 8 8l-2 2a5 5 0 0 1-8-8Z"/><path d="M14 10l6-6M4 20l6-6"/>',
  electrician: '<path d="M13 2 4 14h7l-1 8 9-12h-7l1-8Z"/>',
  plumber: '<path d="M14.7 6.3a4 4 0 0 0 5 5L21 20l-2 1-9.7-9.7a4 4 0 0 1-5-5L6 9l3-3 5.7.3Z"/>',
  laundry: '<path d="M6 3h12l1 18H5L6 3Z"/><path d="M9 7h6M12 11v6M9 14h6"/>',
  pharmacy: '<path d="M12 5v14M5 12h14"/>',
  other: '<path d="M4 8h16l-1.5 12h-13L4 8Z"/><path d="M8 8V6a4 4 0 0 1 8 0v2"/>',
};

/** Small white-on-colour icon for a service category. */
export function serviceGlyph(cat: ServiceCategory): string {
  return `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${GLYPH_PATHS[cat] || GLYPH_PATHS.other}</svg>`;
}

export function categoryMeta(id: ServiceCategory) {
  return SERVICE_CATEGORIES.find((c) => c.id === id) || SERVICE_CATEGORIES[SERVICE_CATEGORIES.length - 1]!;
}

const P_KEY = 'mp.services.v1';
const C_KEY = 'mp.serviceChats.v1';

// localStorage in the browser; in-memory fallback keeps this testable.
const mem = new Map<string, string>();
function kvGet(k: string): string | null {
  try { return globalThis.localStorage?.getItem(k) ?? mem.get(k) ?? null; } catch { return mem.get(k) ?? null; }
}
function kvSet(k: string, v: string) {
  mem.set(k, v);
  try { globalThis.localStorage?.setItem(k, v); } catch { /* blocked */ }
}

function uid(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

export function loadProviders(): ServiceProvider[] {
  try {
    const list = JSON.parse(kvGet(P_KEY) || '[]') as ServiceProvider[];
    if (!Array.isArray(list)) return [];
    const real = list.filter((p) => p && !String(p.id).startsWith('demo-') && Number.isFinite(p.lat) && Number.isFinite(p.lon));
    if (real.length !== list.length) kvSet(P_KEY, JSON.stringify(real));
    return real;
  } catch { return []; }
}

function saveProviders(list: ServiceProvider[]) {
  kvSet(P_KEY, JSON.stringify(list));
}

/** Category-aware form hints: auto-filled note and indicator chips. */
export const CATEGORY_HINTS: Record<ServiceCategory, { note: string; indicators: string[] }> = {
  pharmacy: { note: 'Medicines, health items, first aid. Home delivery nearby.', indicators: ['Open now', '24×7', 'Home delivery', 'Prescription needed', 'UPI accepted'] },
  grocery: { note: 'Groceries, snacks, household items. Delivery nearby.', indicators: ['Open now', 'Home delivery', 'UPI accepted', 'Card accepted', 'Fresh stock'] },
  meat: { note: 'Fresh chicken and mutton, cut to order. Home delivery.', indicators: ['Fresh today', 'Cut to order', 'Halal', 'Home delivery', 'Open now'] },
  maid: { note: 'House cleaning, cooking help and laundry by the hour.', indicators: ['Verified', 'Hourly', 'Live-in', 'Cooking', 'Cleaning'] },
  electrician: { note: 'Wiring, fans, switches, inverter and appliance repairs.', indicators: ['Open now', 'Emergency call', 'Warranty on work', 'Visit charge'] },
  plumber: { note: 'Taps, leaks, tanks, motors and bathroom fittings.', indicators: ['Open now', 'Emergency call', 'Warranty on work', 'Visit charge'] },
  laundry: { note: 'Wash, iron and dry-clean. Pickup and drop nearby.', indicators: ['Pickup & drop', 'Same day', 'Ironing', 'Dry clean', 'Open now'] },
  other: { note: 'Ask for availability and price.', indicators: ['Open now', 'Home delivery', 'UPI accepted'] },
};

export function suggestForCategory(cat: ServiceCategory): { note: string; indicators: string[] } {
  return CATEGORY_HINTS[cat] || CATEGORY_HINTS.other;
}

export function addProvider(p: Omit<ServiceProvider, 'id' | 'createdAt'>): ServiceProvider {
  const item: ServiceProvider = { ...p, id: uid('svc'), createdAt: Date.now() };
  const list = [item, ...loadProviders()];
  saveProviders(list);
  return item;
}

export function removeProvider(id: string) {
  saveProviders(loadProviders().filter((p) => p.id !== id));
  const chats = loadChats();
  delete chats[id];
  kvSet(C_KEY, JSON.stringify(chats));
}

type Chats = Record<string, ServiceMessage[]>;

function loadChats(): Chats {
  try { return JSON.parse(kvGet(C_KEY) || '{}') as Chats; } catch { return {}; }
}

export function getChat(providerId: string): ServiceMessage[] {
  return loadChats()[providerId] || [];
}

/** A local auto-reply keeps the chat useful without a live shop on the other side. */
export function autoReply(text: string, provider?: ServiceProvider): string {
  const t = text.toLowerCase();
  const name = provider?.name || 'the shop';
  if (/price|rate|cost|how much|charge|₹|rs/.test(t)) return `Hi, ${name} here. Prices depend on what you need — send your list and I'll confirm the total.`;
  if (/available|open|now|today|when|time/.test(t)) return `We're available now (usually 9 AM – 9 PM). How soon do you need it?`;
  if (/where|address|location|reach|directions/.test(t)) return `We're ${provider?.area || 'nearby'} — open the pin on the map for directions. Delivery nearby is possible.`;
  if (/deliver|home|come/.test(t)) return `Yes, we can come to you. Share your area and what you need, and I'll confirm the visit time.`;
  if (/thanks|thank you|ok|okay/.test(t)) return `Anytime! Ping me when you need it.`;
  return `Thanks for messaging ${name}. Tell me what you need and your area, and I'll confirm availability.`;
}

export function sendMessage(providerId: string, text: string, provider?: ServiceProvider): ServiceMessage[] {
  const clean = text.trim();
  const chats = loadChats();
  const list = chats[providerId] || [];
  if (clean) list.push({ id: uid('msg'), from: 'me', text: clean, at: Date.now() });
  list.push({ id: uid('msg'), from: 'provider', text: autoReply(clean, provider), at: Date.now() + 1 });
  chats[providerId] = list.slice(-80);
  kvSet(C_KEY, JSON.stringify(chats));
  return chats[providerId];
}

/* ------------------------- backend sync ------------------------- */

export function canSync(): boolean {
  return isConfigured() && !!getToken();
}

export function mergeProviders(local: ServiceProvider[], remote: ServiceProvider[]): ServiceProvider[] {
  const seen = new Set<string>();
  const out: ServiceProvider[] = [];
  for (const p of [...remote, ...local]) {
    const key = `${p.source || 'local'}-${p.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(p);
  }
  return out;
}

export async function fetchRemoteProviders(q?: string): Promise<ServiceProvider[]> {
  if (!isConfigured()) return [];
  const rows = await api.listServices(q);
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    category: (SERVICE_CATEGORIES.some((c) => c.id === r.category) ? r.category : 'other') as ServiceCategory,
    phone: r.phone,
    upiId: r.upiId,
    area: r.area || 'Hyderabad',
    lat: Number(r.lat) || 0,
    lon: Number(r.lon) || 0,
    note: r.note || '',
    indicators: r.indicators ? String(r.indicators).split(',').map((s) => s.trim()).filter(Boolean) : undefined,
    rating: Number(r.rating || 0),
    createdAt: Number(r.createdAt || 0),
    ownerId: r.ownerId,
    source: 'backend',
  }));
}

export async function publishProvider(p: {
  name: string; category: ServiceCategory; phone?: string; area: string; lat: number; lon: number; note: string; indicators?: string[];
}): Promise<ServiceProvider | null> {
  if (!canSync()) return null;
  const r = await api.saveService({ ...p, indicators: p.indicators?.join(',') });
  return {
    id: r.id, name: r.name, category: p.category, phone: r.phone, upiId: r.upiId,
    area: r.area || p.area, lat: Number(r.lat) || p.lat, lon: Number(r.lon) || p.lon,
    note: r.note || p.note, indicators: p.indicators, rating: Number(r.rating || 0),
    createdAt: Number(r.createdAt || Date.now()), ownerId: r.ownerId, source: 'backend',
  };
}

/* ------------------------- live web listings (OpenStreetMap via Photon) ------------------------- */

const PHOTON = 'https://photon.komoot.io/api/';

const PHOTON_QUERIES: Partial<Record<ServiceCategory, string[]>> = {
  pharmacy: ['pharmacy'],
  grocery: ['supermarket', 'grocery'],
  meat: ['butcher'],
  laundry: ['laundry'],
  electrician: ['electrician'],
  plumber: ['plumber'],
  maid: ['hairdresser'],
  other: [],
};

/**
 * Real nearby places from OpenStreetMap (Photon geocoder, free, CORS-enabled).
 * Results are filtered to the category and to a radius around the user.
 */
export async function fetchInternetProviders(center: { lat: number; lng: number }, cat: 'all' | ServiceCategory, radiusM = 6000): Promise<ServiceProvider[]> {
  const cats: ServiceCategory[] = cat === 'all' ? (['pharmacy', 'grocery', 'meat', 'laundry'] as ServiceCategory[]) : [cat];
  const jobs = cats.flatMap((c) => (PHOTON_QUERIES[c] || []).map((q) => ({ c, q })));
  if (!jobs.length) return [];

  const results = await Promise.all(jobs.slice(0, 5).map(async ({ c, q }) => {
    const out: ServiceProvider[] = [];
    try {
      const url = `${PHOTON}?q=${encodeURIComponent(q)}&lat=${center.lat}&lon=${center.lng}&limit=15`;
      const res = await fetch(url, { headers: { Accept: 'application/json' } });
      if (!res.ok) return out;
      const json = await res.json() as { features?: any[] };
      for (const f of json.features || []) {
        const coords = f?.geometry?.coordinates;
        const lat = Array.isArray(coords) ? Number(coords[1]) : NaN;
        const lon = Array.isArray(coords) ? Number(coords[0]) : NaN;
        if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
        if (distanceM({ lat: center.lat, lon: center.lng }, { lat, lon }) > radiusM) continue;
        const pr = f.properties || {};
        const name = String(pr.name || pr.street || categoryMeta(c).label);
        out.push({
          id: `osm-${pr.osm_type || ''}${pr.osm_id || `${lat.toFixed(4)}-${lon.toFixed(4)}`}-${c}`,
          name,
          category: c,
          phone: pr.phone || undefined,
          area: [pr.street, pr.locality, pr.district, pr.city].filter(Boolean).slice(0, 2).join(', ') || 'Hyderabad',
          lat, lon,
          note: [pr.osm_value, pr.street].filter(Boolean).join(' · ') || categoryMeta(c).label,
          rating: 0,
          createdAt: 0,
          source: 'osm',
        });
      }
    } catch { /* offline or blocked: just no web listings */ }
    return out;
  }));

  // de-duplicate the same shop returned for two queries
  const seen = new Set<string>();
  return results.flat().filter((p) => {
    const k = p.name.toLowerCase() + '|' + p.lat.toFixed(2) + ',' + p.lon.toFixed(2);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  }).slice(0, 40);
}

function chatFromRemote(rows: Array<{ id: string; fromId: string; fromName: string; text: string; at: number }>): ServiceMessage[] {
  const me = getUser()?.id;
  return rows.map((m) => ({
    id: m.id,
    from: m.fromId === me ? 'me' : 'provider',
    fromName: m.fromName,
    text: m.text,
    at: Number(m.at) || 0,
  }));
}

export async function fetchRemoteMessages(serviceId: string): Promise<ServiceMessage[]> {
  if (!canSync()) return [];
  return chatFromRemote(await api.listServiceMessages(serviceId));
}

export async function postRemoteMessage(serviceId: string, text: string): Promise<ServiceMessage[]> {
  if (!canSync()) throw new Error('Sign in to chat with this provider.');
  await api.sendServiceMessage({ serviceId, text });
  return fetchRemoteMessages(serviceId);
}

export async function requestBooking(provider: ServiceProvider, amount: number, note: string): Promise<ServiceBooking | null> {
  if (!canSync() || provider.source !== 'backend') return null;
  const b = await api.createServiceBooking({ serviceId: provider.id, amount: amount > 0 ? amount : undefined, note });
  return {
    id: b.id, serviceName: b.serviceName, status: b.status,
    amount: b.amount != null && b.amount !== '' ? Number(b.amount) : undefined,
    upiLink: b.upiLink, createdAt: Number(b.createdAt) || Date.now(),
    ownerId: b.ownerId, userId: b.userId,
  };
}

export async function fetchBookings(): Promise<ServiceBooking[]> {
  if (!canSync()) return [];
  const rows = await api.listServiceBookings();
  return rows.map((b) => ({
    id: b.id, serviceName: b.serviceName, status: b.status,
    amount: b.amount != null && b.amount !== '' ? Number(b.amount) : undefined,
    upiLink: b.upiLink, createdAt: Number(b.createdAt) || 0,
    ownerId: b.ownerId, userId: b.userId,
  }));
}

export async function updateBooking(id: string, status: string): Promise<void> {
  await api.updateServiceBooking({ id, status });
}

