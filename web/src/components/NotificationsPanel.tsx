import { useEffect, useState } from 'react';
import {
  NOTIFICATION_EVENT, clearNotifications, loadNotifications, markAllRead, markRead,
  removeNotification, type AppNotification,
} from '../lib/notifications';
import { formatTime } from '../lib/chat';
import { RefreshButton } from './ui';
import { BellIcon, XIcon } from './Icons';

interface Props {
  open: boolean;
  onClose: () => void;
  onRefresh: () => void;
  refreshing?: boolean;
  /** Tap a notification → open what it points to (ride/requests/account…). */
  onOpen?: (n: AppNotification) => void;
}

/** Top-right notifications sheet. Close (X) lives at the top-right, per spec. */
export function NotificationsPanel({ open, onClose, onRefresh, refreshing, onOpen }: Props) {
  const [items, setItems] = useState<AppNotification[]>(() => loadNotifications());

  useEffect(() => {
    const sync = () => setItems(loadNotifications());
    window.addEventListener(NOTIFICATION_EVENT, sync);
    return () => window.removeEventListener(NOTIFICATION_EVENT, sync);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  function act(fn: () => void) {
    fn();
    setItems(loadNotifications());
  }

  return (
    <div className="notif-backdrop" onClick={onClose} role="presentation">
      <section className="notif-panel" role="dialog" aria-label="Notifications" onClick={(e) => e.stopPropagation()}>
        <header className="notif-head">
          <h3><BellIcon size={16} /> Notifications</h3>
          <div className="notif-head-actions">
            <RefreshButton onRefresh={onRefresh} refreshing={refreshing} label="Refresh notifications" />
            <button type="button" className="icon-btn notif-close" onClick={onClose} aria-label="Close notifications"><XIcon size={17} /></button>
          </div>
        </header>
        <div className="notif-tools row small">
          <button type="button" className="btn ghost small" onClick={() => act(markAllRead)}>Mark all read</button>
          <button type="button" className="btn ghost small" onClick={() => act(clearNotifications)}>Clear all</button>
        </div>
        <div className="notif-list">
          {items.length === 0 ? (
            <p className="hint">No notifications yet. Ride updates and admin notices will appear here.</p>
          ) : items.map((n) => (
            <article key={n.id} className={`notif-item ${n.read ? 'read' : 'unread'}`}>
              <div className="notif-main">
                <button
                  type="button"
                  className="notif-title"
                  onClick={() => { act(() => markRead(n.id)); onOpen?.(n); }}
                  title="Open"
                >
                  {n.title} <span aria-hidden="true">›</span>
                </button>
                {n.body && <p>{n.body}</p>}
                <small>{formatTime(n.at)} · {new Date(n.at).toLocaleDateString()}</small>
              </div>
              <button type="button" className="icon-btn" onClick={() => act(() => removeNotification(n.id))} aria-label="Dismiss notification"><XIcon size={14} /></button>
            </article>
          ))}
        </div>
      </section>
    </div>
  );
}
