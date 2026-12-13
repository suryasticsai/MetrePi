import { useEffect, useMemo, useState } from 'react';
import { MapView } from '../components/MapView';
import { RadarOverlay } from '../components/RadarOverlay';
import { FareBreakdownView } from '../components/FareBreakdown';
import { api, isConfigured, type BackendRideRecord, type DriverRecord } from '../lib/api';
import { calculateFare, money } from '../lib/fare';
import { DEFAULT_FARE_CONFIG } from '../lib/constants';
import { getRoute } from '../lib/osrm';
import { PinIcon } from '../components/Icons';
import type { TripInvite } from '../lib/types';

interface Props {
  invite: TripInvite;
  onBack: () => void;
}

function statusText(s?: string) {
  const t = String(s || '').toUpperCase();
  if (t === 'IN_PROGRESS') return 'Trip in progress';
  if (t === 'AGREED') return 'Fare agreed — trip starting';
  if (t === 'COMPLETED') return 'Trip completed';
  if (t === 'PENDING') return 'Waiting to start';
  return t || 'Live';
}

/**
 * View-only tracking page for shared trip links opened on another phone:
 * live GPS + ride/driver details only — no chat, cancel or negotiation.
 */
export function ViewerScreen({ invite, onBack }: Props) {
  const [ride, setRide] = useState<BackendRideRecord | null>(null);
  const [driver, setDriver] = useState<DriverRecord | null>(null);
  const [pings, setPings] = useState<Array<{ lat: number; lng: number; ts: number }>>([]);
  const [geometry, setGeometry] = useState<number[][] | undefined>(invite.routeGeometry);
  const backendId = invite.backendId || (invite.tripId.startsWith('ride_') ? invite.tripId : '');

  useEffect(() => {
    if (geometry || !invite.pickup.lat || !invite.drop.lat) return;
    let alive = true;
    void getRoute(invite.pickup, invite.drop).then((r) => { if (alive) setGeometry(r.geometry); }).catch(() => {});
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!backendId || !isConfigured()) return;
    let alive = true;
    const poll = async () => {
      try {
        const d = await api.getRide(backendId, invite.qrToken);
        if (!alive) return;
        setRide(d.ride);
        if (d.driver) setDriver(d.driver);
        const locs = await api.getLocations(backendId).catch(() => []);
        if (alive) setPings(locs);
      } catch { /* static invite details remain visible */ }
    };
    void poll();
    const t = setInterval(() => void poll(), 4000);
    return () => { alive = false; clearInterval(t); };
  }, [backendId, invite.qrToken]);

  const lastPing = pings[pings.length - 1];
  const status = statusText(ride?.status);
  const live = String(ride?.status || '').toUpperCase() === 'IN_PROGRESS';
  const fare = useMemo(() => calculateFare(
    Number(ride?.actualKm || ride?.km || invite.distanceKm || 0),
    Number(ride?.agreedRate || invite.perKmRate || invite.suggestedRate || 12),
    DEFAULT_FARE_CONFIG,
  ), [ride, invite]);

  const markers = [
    { ...invite.pickup, kind: 'pickup' as const, label: `Pickup: ${invite.pickup.label}` },
    { ...invite.drop, kind: 'drop' as const, label: `Drop: ${invite.drop.label}` },
    ...(lastPing ? [{ lat: lastPing.lat, lng: lastPing.lng, kind: 'driver' as const, label: 'Driver — live' }] : []),
  ];

  return (
    <div className="screen">
      <div className="card">
        <div className="trip-head">
          <h2>Live trip tracking</h2>
          <span className="badge">View only</span>
        </div>
        <p className="hint">{status}{live ? ' · GPS updating live' : lastPing ? ' · last known position shown' : ''}</p>
        <div className="radar-wrap">
          <MapView controls center={lastPing ?? invite.pickup} markers={markers} route={geometry} track={pings} height={300} followDriver={live && !!lastPing} />
          {live && !lastPing && <RadarOverlay label="Waiting for driver GPS…" sub="The driver shares live location once the trip starts" />}
        </div>
        <div className="fare-rows" style={{ marginTop: 8 }}>
          <div><span>From</span><b><PinIcon size={12} /> {invite.pickup.label}</b></div>
          <div><span>To</span><b><PinIcon size={12} /> {invite.drop.label}</b></div>
          {(driver || ride?.driverName) && <div><span>Driver</span><b>{driver?.name || ride?.driverName}{driver?.vehicleNo ? ` · ${driver.vehicleNo}` : ''}</b></div>}
          {ride?.passengerName && <div><span>Passenger</span><b>{ride.passengerName}</b></div>}
          <div><span>Distance</span><b>{fare.distanceKm.toFixed(2)} km · ₹{money(fare.agreedRate)}/km</b></div>
        </div>
        <FareBreakdownView fare={fare} />
        <p className="hint">You are viewing a shared trip. For safety, messages and ride controls are disabled here — the traveller controls the ride from their own phone.</p>
        <button type="button" className="btn primary" onClick={onBack}>Open MetrePi</button>
      </div>
    </div>
  );
}
