import { useEffect, useState } from 'react';
import { api, getToken, isConfigured, type BackendRideRecord } from '../lib/api';
import { backendRideToTrip } from '../lib/backendSync';
import { buildInvite } from '../lib/qr';
import { calculateFare, money } from '../lib/fare';
import { haversineKm } from '../lib/geo';
import { DEFAULT_FARE_CONFIG } from '../lib/constants';
import { usePresence } from '../hooks/usePresence';
import { BellIcon, XIcon } from './Icons';
import type { TripInvite } from '../lib/types';

const DISMISS_KEY = 'mp.tileDismissed.v1';

function loadDismissed(): Record<string, number> {
  try { return JSON.parse(localStorage.getItem(DISMISS_KEY) || '{}') as Record<string, number>; } catch { return {}; }
}
function saveDismissed(m: Record<string, number>) {
  try { localStorage.setItem(DISMISS_KEY, JSON.stringify(m)); } catch { /* ignore */ }
}

interface Props {
  /** Signed-in user present (component self-checks for a driver record). */
  onOpenRide: (invite: TripInvite) => void;
}

/**
 * Hovering tile for drivers: newest open/targeted ride with Open / Reject,
 * pickup→drop, per-km price, estimate and distance-to-pickup.
 */
export function DriverAlerts({ onOpenRide }: Props) {
  const [ride, setRide] = useState<BackendRideRecord | null>(null);
  const [myDriverId, setMyDriverId] = useState('');
  const [dismissed, setDismissed] = useState<Record<string, number>>(loadDismissed);
  const { me } = usePresence();

  useEffect(() => {
    if (!isConfigured() || !getToken()) return;
    let alive = true;
    void api.me().then((m) => { if (alive && m.driver?.id) setMyDriverId(m.driver.id); }).catch(() => {});
    const poll = async () => {
      try {
        const list = await api.listOpenRides();
        if (!alive) return;
        const now = Date.now();
        const fresh = list.filter((r) => now - Number(r.createdAt || 0) < 1000 * 60 * 60 * 2);
        fresh.sort((a, b) => {
          const aTarget = myDriverId && a.driverId === myDriverId ? 0 : 1;
          const bTarget = myDriverId && b.driverId === myDriverId ? 0 : 1;
          if (aTarget !== bTarget) return aTarget - bTarget;
          return Number(b.createdAt || 0) - Number(a.createdAt || 0);
        });
        const next = fresh.find((r) => {
          const until = dismissed[r.id] || 0;
          return until <= now;
        }) ?? null;
        setRide((cur) => (cur?.id === next?.id ? cur : next));
      } catch { /* open rides unavailable: tile stays hidden */ }
    };
    void poll();
    const t = setInterval(() => void poll(), 20000);
    return () => { alive = false; clearInterval(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [myDriverId]);

  if (!myDriverId || !ride) return null;
  const r = ride;

  const targeted = r.driverId === myDriverId;
  const kmToPickup = me && r.fromLat !== undefined && r.fromLat !== null && String(r.fromLat) !== ''
    ? haversineKm(me, { lat: Number(r.fromLat), lng: Number(r.fromLng) })
    : null;
  const estimate = calculateFare(Number(r.km || 0), Number(r.rate || 12), DEFAULT_FARE_CONFIG);

  function dismiss(hours: number) {
    const next = { ...dismissed, [r.id]: Date.now() + hours * 3600 * 1000 };
    setDismissed(next);
    saveDismissed(next);
    setRide(null);
  }

  function reject() {
    if (targeted) {
      // Declining a ride sent to you: ride stays open for other drivers.
      void api.sendOffer(r.id, Number(r.rate || 12), 'decline', r.qrToken).catch(() => {});
      dismiss(24);
    } else {
      dismiss(0.5);
    }
  }

  function open() {
    const trip = backendRideToTrip(r, [], null, DEFAULT_FARE_CONFIG);
    onOpenRide(buildInvite(trip));
    dismiss(24); // don't nag again about the same ride
  }

  return (
    <aside className="driver-tile" role="alert" aria-label="New ride request">
      <div className="driver-tile-head">
        <span><BellIcon size={14} /> {targeted ? 'Ride requested you' : 'Open ride nearby'}</span>
        <button type="button" className="icon-btn driver-tile-x" onClick={() => dismiss(0.5)} aria-label="Hide for now"><XIcon size={14} /></button>
      </div>
      <div className="driver-tile-route">
        <b>{String(r.from || 'Pickup')}</b> → <b>{String(r.to || 'Drop')}</b>
      </div>
      <div className="hint" style={{ margin: 0 }}>
        ₹{money(Number(r.rate || 0))}/km · est. ₹{money(estimate.total)} · {Number(r.km || 0).toFixed(1)} km trip
        {kmToPickup !== null && ` · ${kmToPickup.toFixed(1)} km to pickup`}
      </div>
      <div className="row small" style={{ margin: '6px 0 0' }}>
        <button type="button" className="btn primary small" onClick={open}>Open</button>
        <button type="button" className="btn danger small" onClick={reject}>Reject</button>
      </div>
    </aside>
  );
}
