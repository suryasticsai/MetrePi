/* Watches active Bus-to-Auto handoffs and alerts when the bus nears your stop. */

import { useEffect } from 'react';
import { tgBuses, tgStops } from '../lib/tgSrc';
import { distanceM } from '../lib/busMap';
import { loadHandoffs, updateHandoff } from '../lib/handoff';
import { toast } from '../lib/toast';

export function useBusHandoff() {
  useEffect(() => {
    const check = async () => {
      const list = loadHandoffs().filter((h) => !h.done);
      for (const h of list) {
        try {
          let stopLat = h.stopLat;
          let stopLon = h.stopLon;
          if (stopLat == null || stopLon == null) {
            const stops = await tgStops(h.alight, undefined, undefined, 1);
            const st = stops[0];
            if (!st) continue;
            stopLat = st.lat;
            stopLon = st.lon;
            updateHandoff(h.id, { stopLat, stopLon });
          }
          if (!h.busRoute) continue;
          const buses = await tgBuses({ route: h.busRoute, lat: stopLat, lon: stopLon, radius_m: 8000, limit: 100 });
          const nearest = buses
            .map((b) => ({ b, d: distanceM({ lat: stopLat!, lon: stopLon! }, { lat: b.lat, lon: b.lon }) }))
            .sort((a, b) => a.d - b.d)[0];
          if (nearest && nearest.d <= h.radiusM && !h.notified) {
            updateHandoff(h.id, { notified: true });
            const dist = nearest.d < 1000 ? Math.round(nearest.d) + ' m' : (nearest.d / 1000).toFixed(1) + ' km';
            const msg = `${h.busRoute} is ${dist} from ${h.alight}. Book your auto now.`;
            toast.success('Bus-to-Auto handoff', msg);
            try {
              const reg = await navigator.serviceWorker?.ready;
              if (reg) await reg.showNotification('Book your auto now', { body: msg, icon: './icons/icon-192.png', tag: h.id });
            } catch { /* notifications unavailable */ }
          }
        } catch { /* offline: try next minute */ }
      }
    };
    void check();
    const t = window.setInterval(() => void check(), 60000);
    return () => window.clearInterval(t);
  }, []);
}
