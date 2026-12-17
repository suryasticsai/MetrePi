import { useEffect, useState } from 'react';
import { CheckIcon, AlertIcon, InfoIcon, XIcon } from './Icons';
import { subscribeToast } from '../lib/toast';
import type { ToastItem } from '../lib/toast';

const LIFE_MS = 4200;

const ICON = { success: CheckIcon, error: AlertIcon, info: InfoIcon } as const;

/** Floating toast stack: animated, dismissable, auto-expiring. */
export function Toaster() {
  const [items, setItems] = useState<ToastItem[]>([]);

  useEffect(() => subscribeToast((t) => {
    setItems((list) => [...list.slice(-3), t]);
    window.setTimeout(() => {
      setItems((list) => list.filter((x) => x.id !== t.id));
    }, LIFE_MS);
  }), []);

  if (!items.length) return null;

  return (
    <div className="toaster" role="status" aria-live="polite">
      {items.map((t) => {
        const Icon = ICON[t.kind];
        return (
          <div key={t.id} className={`toast ${t.kind}`}>
            <span className="toast-icon"><Icon size={15} /></span>
            <div className="toast-body">
              <b>{t.title}</b>
              {t.msg && <span>{t.msg}</span>}
            </div>
            <button
              type="button" className="toast-x" aria-label="Dismiss"
              onClick={() => setItems((list) => list.filter((x) => x.id !== t.id))}
            >
              <XIcon size={13} />
            </button>
            <i className="toast-bar" style={{ animationDuration: `${LIFE_MS}ms` }} />
          </div>
        );
      })}
    </div>
  );
}
