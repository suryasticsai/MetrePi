/* Checks bus reminders app-wide (any tab) every minute while the app is open,
 * using the service worker for notifications when it is available. */

import { useEffect } from 'react';
import { tgBuses } from '../lib/tgSrc';
import { dueReminders, loadReminders, markReminderDone } from '../lib/reminders';
import { toast } from '../lib/toast';

export function useBusReminders() {
  useEffect(() => {
    let alive = true;
    const check = async () => {
      const list = loadReminders().filter((r) => !r.done);
      const first = list[0];
      if (!first) return;
      try {
        const buses = await tgBuses({ lat: first.lat, lon: first.lon, radius_m: 15000, limit: 300 });
        if (!alive) return;
        const hits = dueReminders(list, buses);
        for (const h of hits) {
          const dist = h.distance < 1000 ? Math.round(h.distance) + ' m' : (h.distance / 1000).toFixed(1) + ' km';
          const msg = `${h.reminder.route || h.reg} is ${dist} away from you`;
          toast.success('Bus arriving near you', msg);
          try {
            const reg = await navigator.serviceWorker?.ready;
            if (reg) await reg.showNotification('Bus arriving near you', { body: msg, icon: './icons/icon-192.png', tag: h.reminder.id });
            else if ('Notification' in window && Notification.permission === 'granted') new Notification('Bus arriving near you', { body: msg, tag: h.reminder.id });
          } catch { /* notifications unavailable */ }
          markReminderDone(h.reminder.id);
        }
      } catch { /* offline: try again next minute */ }
    };
    void check();
    const t = window.setInterval(() => void check(), 60000);
    return () => { alive = false; window.clearInterval(t); };
  }, []);
}
