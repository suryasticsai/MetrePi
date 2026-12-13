export interface AppNotification {
  id: string;
  title: string;
  body: string;
  at: number;
  read: boolean;
  kind?: string;
  /** Ride this notification belongs to (tap opens it). */
  rideId?: string;
}

const KEY = 'metrepi.notifications.v1';
export const NOTIFICATION_EVENT = 'metrepi-notifications-changed';

export function loadNotifications(): AppNotification[] {
  try {
    const raw = localStorage.getItem(KEY);
    const parsed = raw ? (JSON.parse(raw) as AppNotification[]) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function save(list: AppNotification[]) {
  localStorage.setItem(KEY, JSON.stringify(list.slice(0, 50)));
  window.dispatchEvent(new CustomEvent(NOTIFICATION_EVENT));
}

export function pushNotification(title: string, body: string, kind = 'local', rideId?: string): AppNotification {
  const item: AppNotification = { id: `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`, title, body, at: Date.now(), read: false, kind, rideId: rideId || undefined };
  save([item, ...loadNotifications()]);
  return item;
}

export function mergeNotifications(existing: AppNotification[], incoming: AppNotification[]): AppNotification[] {
  const byId = new Map<string, AppNotification>();
  existing.forEach((n) => byId.set(n.id, n));
  incoming.forEach((n) => { if (!byId.has(n.id)) byId.set(n.id, n); });
  return [...byId.values()].sort((a, b) => b.at - a.at).slice(0, 50);
}

export function markAllRead() {
  save(loadNotifications().map((n) => ({ ...n, read: true })));
}

export function persistNotifications(list: AppNotification[]) {
  save(list);
}

export function markRead(id: string) {
  save(loadNotifications().map((n) => (n.id === id ? { ...n, read: true } : n)));
}

export function removeNotification(id: string) {
  save(loadNotifications().filter((n) => n.id !== id));
}

export function clearNotifications() {
  save([]);
}

export function unreadCount(list: AppNotification[] = loadNotifications()): number {
  return list.filter((n) => !n.read).length;
}
