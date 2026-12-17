/* Local-first nearby services directory + chat threads.
 * Providers and conversations live on this device; a backend can sync later. */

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
}

export interface ServiceMessage {
  id: string;
  from: 'me' | 'provider';
  text: string;
  at: number;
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
