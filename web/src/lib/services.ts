/* Local-first nearby services directory + chat threads.
 * Providers and conversations live on this device, and sync through the
 * MetrePi backend when it is configured (real two-way chat + bookings). */

import { api, isConfigured, getToken, getUser } from './api';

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
  demo?: boolean;
  /** Set for listings that live in the shared backend. */
  remote?: boolean;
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
    return Array.isArray(list) ? list.filter((p) => p && Number.isFinite(p.lat) && Number.isFinite(p.lon)) : [];
  } catch { return []; }
}

function saveProviders(list: ServiceProvider[]) {
  kvSet(P_KEY, JSON.stringify(list));
}

/** First run: a few clearly-marked demo listings around the user so the flow is explorable. */
export function ensureSeedProviders(center: { lat: number; lng: number }): ServiceProvider[] {
  const existing = loadProviders();
  if (existing.length) return existing;
  const now = Date.now();
  const seed: ServiceProvider[] = [
    {
      id: 'demo-grocery', name: 'Sri Balaji General Store', category: 'grocery', area: 'Near you',
      lat: center.lat + 0.002, lon: center.lng + 0.001,
      note: 'Groceries, snacks, household items. Delivery nearby.', rating: 4.5, createdAt: now, demo: true,
    },
    {
      id: 'demo-maid', name: 'Lakshmi Home Help', category: 'maid', area: 'Near you',
      lat: center.lat - 0.0015, lon: center.lng + 0.002,
      note: 'House cleaning, cooking help and laundry by the hour.', rating: 4.7, createdAt: now, demo: true,
    },
    {
      id: 'demo-meat', name: 'Hyderabad Fresh Meats', category: 'meat', area: 'Near you',
      lat: center.lat + 0.001, lon: center.lng - 0.002,
      note: 'Chicken and mutton, fresh daily. Home delivery.', rating: 4.3, createdAt: now, demo: true,
    },
  ];
  saveProviders(seed);
  return seed;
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
    const key = p.remote ? 'r-' + p.id : 'l-' + p.id;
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
    rating: Number(r.rating || 0),
    createdAt: Number(r.createdAt || 0),
    ownerId: r.ownerId,
    remote: true,
  }));
}

export async function publishProvider(p: {
  name: string; category: ServiceCategory; phone?: string; area: string; lat: number; lon: number; note: string;
}): Promise<ServiceProvider | null> {
  if (!canSync()) return null;
  const r = await api.saveService(p);
  return {
    id: r.id, name: r.name, category: p.category, phone: r.phone, upiId: r.upiId,
    area: r.area || p.area, lat: Number(r.lat) || p.lat, lon: Number(r.lon) || p.lon,
    note: r.note || p.note, rating: Number(r.rating || 0), createdAt: Number(r.createdAt || Date.now()),
    ownerId: r.ownerId, remote: true,
  };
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
  if (!canSync() || !provider.remote) return null;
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

