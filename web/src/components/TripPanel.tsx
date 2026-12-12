import { useEffect, useRef, useState } from 'react';
import { MapView } from './MapView';
import { FareBreakdownView } from './FareBreakdown';
import { SosButton } from './SosButton';
import { StarIcon } from './Icons';
import { calculateFare, money } from '../lib/fare';
import { haversineKm } from '../lib/geo';
import { buildUpiLink } from '../lib/upi';
import { shareOrCopy } from '../lib/share';
import { buildCompactInviteLink } from '../lib/sharelink';
import { applyEvent } from '../lib/trip';
import { BusyButton } from './ui';
import { UsersIcon } from './Icons';
import type { FareConfig, PeerMessage, Role, Trip, TripPing } from '../lib/types';

interface Props {
  trip: Trip;
  role: Role;
  config: FareConfig;
  onUpdate: (t: Trip) => void;
  send: (m: PeerMessage) => void;
  /** Share-link url for SOS / trip-share. */
  shareUrl?: string;
  /** Called for every GPS ping (backend save, polling screens). */
  onPing?: (p: TripPing) => void;
  /** Called alongside SOS so screens can log/notify. */
  onSos?: () => void;
  /** Backend sync in flight while ending the trip. */
  ending?: boolean;
}

export function TripPanel({ trip, role, config, onUpdate, send, shareUrl, onPing, onSos, ending }: Props) {
  const [sharingLocation, setSharingLocation] = useState(false);
  const [locError, setLocError] = useState<string | null>(null);
  const watchRef = useRef<number | null>(null);
  const tripRef = useRef(trip);
  tripRef.current = trip;
  const onPingRef = useRef(onPing);
  onPingRef.current = onPing;

  const tracked = trip.trackedDistanceKm ?? 0;
  const inProgress = trip.negotiation.state === 'IN_PROGRESS';
  const completed = trip.negotiation.state === 'COMPLETED';
  const [splitCount, setSplitCount] = useState(1);

  // Live meters: current speed from the last two GPS pings, fare ticking with tracked km.
  const speedKmh = (() => {
    const a = trip.pings[trip.pings.length - 2];
    const b = trip.pings[trip.pings.length - 1];
    if (!a || !b || b.ts <= a.ts) return null;
    const kmh = (haversineKm(a, b) / ((b.ts - a.ts) / 3600000));
    return Number.isFinite(kmh) && kmh < 200 ? Math.round(kmh) : null;
  })();
  const agreedRate = trip.agreedRate ?? trip.negotiation.agreedRate ?? trip.suggestedRate;
  const liveFare = calculateFare(Math.max(tracked, 0.1), agreedRate, config);
  const progressPct = trip.distanceKm > 0 ? Math.min(100, Math.round((tracked / trip.distanceKm) * 100)) : 0;
  const remainingKm = Math.max(0, trip.distanceKm - tracked);

  function addPing(p: TripPing) {
    const cur = tripRef.current;
    const pings = [...cur.pings, p];
    let dist = cur.trackedDistanceKm ?? 0;
    if (cur.pings.length > 0) {
      const prev = cur.pings[cur.pings.length - 1];
      if (prev) dist += haversineKm(prev, p);
    }
    onUpdate({ ...cur, pings, trackedDistanceKm: dist });
  }

  // Driver GPS is mandatory during a ride: it starts automatically.
  // Passenger location sharing stays opt-in.
  const sharing = role === 'driver' ? inProgress : sharingLocation && inProgress;
  useEffect(() => {
    if (!sharing) return;
    if (!('geolocation' in navigator)) {
      setLocError('Geolocation unavailable.');
      return;
    }
    const id = navigator.geolocation.watchPosition(
      (pos) => {
        const ping: TripPing = {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          ts: Date.now(),
          accuracy: pos.coords.accuracy,
        };
        addPing(ping);
        onPingRef.current?.(ping);
        send({ type: 'location', tripId: tripRef.current.id, lat: ping.lat, lng: ping.lng, ts: ping.ts, accuracy: ping.accuracy });
      },
      (err) => setLocError(err.message),
      { enableHighAccuracy: true, maximumAge: 2000, timeout: 15000 },
    );
    watchRef.current = id;
    return () => {
      if (watchRef.current !== null) navigator.geolocation.clearWatch(watchRef.current);
      watchRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sharing]);

  function endTrip() {
    const cur = tripRef.current;
    if (watchRef.current !== null) navigator.geolocation.clearWatch(watchRef.current);
    setSharingLocation(false);
    const agreed = cur.agreedRate ?? cur.suggestedRate;
    const endedAt = Date.now();
    const finalFare = calculateFare(cur.distanceKm, agreed, config, new Date(endedAt));
    // END_TRIP -> COMPLETED (via reducer)
    const next: Trip = { ...applyEvent(cur, { type: 'END_TRIP' }, config), endedAt, finalFare };
    onUpdate(next);
    send({ type: 'end', tripId: cur.id, ts: endedAt });
  }

  const driverPos = trip.pings[trip.pings.length - 1];
  const markers = [
    { ...trip.pickup, kind: 'pickup' as const, label: `Pickup: ${trip.pickup.label}` },
    { ...trip.drop, kind: 'drop' as const, label: `Drop: ${trip.drop.label}` },
    ...(driverPos ? [{ lat: driverPos.lat, lng: driverPos.lng, kind: 'driver' as const, label: 'Driver (live)' }] : []),
  ];

  const link = shareUrl ?? buildCompactInviteLink(trip);
  const upi = trip.driver?.upiId
    ? buildUpiLink({ payeeVpa: trip.driver.upiId, payeeName: trip.driver.name, amount: trip.finalFare?.total ?? 0, note: `MetrePi trip ${trip.id}` })
    : null;

  return (
    <div className="card trip-panel">
      <div className="trip-head">
        <h3>{completed ? 'Trip complete' : 'Trip in progress'}</h3>
        <span className="hint">
          {trip.distanceKm.toFixed(2)} km · ₹{money(trip.agreedRate ?? trip.suggestedRate)}/km agreed
        </span>
      </div>

      <MapView
        center={driverPos ?? trip.pickup}
        markers={markers}
        route={trip.routeGeometry}
        track={trip.pings}
        followDriver={inProgress && !!driverPos}
        height={280}
      />

      <div className="trip-stats">
        <span>Tracked GPS: <strong>{tracked.toFixed(2)} km</strong></span>
        <span>Routed: <strong>{trip.distanceKm.toFixed(2)} km</strong></span>
        {speedKmh !== null && <span className="speed-chip">{speedKmh} km/h</span>}
      </div>

      {inProgress && (
        <>
          <div className="live-fare" aria-live="polite">
            <div className="lf-amt">₹{money(liveFare.total)}</div>
            <div className="lf-sub">Live fare so far · {tracked.toFixed(2)} km travelled</div>
          </div>
          <div className="trip-progress" role="progressbar" aria-valuenow={progressPct} aria-valuemin={0} aria-valuemax={100} aria-label="Progress to drop">
            <i style={{ width: `${progressPct}%` }} />
          </div>
          <p className="hint" style={{ textAlign: 'center' }}>
            {remainingKm > 0.05 ? `${remainingKm.toFixed(1)} km to drop · ${progressPct}% of the route` : 'Almost there — arriving at drop'}
          </p>
        </>
      )}

      {inProgress && (
        <>
          {role === 'driver' ? (
            <p className="hint gps-live">
              Live GPS sharing is on (mandatory for drivers during a ride).
              {trip.pings.length === 0 ? ' Waiting for the first GPS fix…' : ` ${trip.pings.length} location update${trip.pings.length === 1 ? '' : 's'} shared.`}
            </p>
          ) : (
            <label className="checkbox">
              <input type="checkbox" checked={sharingLocation} onChange={(e) => setSharingLocation(e.target.checked)} />
              Share my live location too (optional for passengers)
            </label>
          )}
          {locError && <p className="hint error">{locError}</p>}
          <div className="row">
            <BusyButton className="primary" busy={!!ending} busyLabel="Ending trip…" onClick={endTrip}>End trip → final fare</BusyButton>
            <button type="button" className="btn" onClick={() => shareOrCopy({ title: 'MetrePi trip', text: `Track my trip: ${link}`, url: link })}>
              Share trip link
            </button>
          </div>
        </>
      )}

      {completed && trip.finalFare && (
        <>
          <FareBreakdownView fare={trip.finalFare} />
          <div className="split-box">
            <div className="split-row">
              <span><UsersIcon size={15} /> Split the fare</span>
              <span className="row small" style={{ margin: 0 }}>
                <button type="button" className="adj-btn" aria-label="Fewer people" onClick={() => setSplitCount((n) => Math.max(1, n - 1))}>−</button>
                <span className="split-n">{splitCount} {splitCount === 1 ? 'person' : 'people'}</span>
                <button type="button" className="adj-btn" aria-label="More people" onClick={() => setSplitCount((n) => Math.min(8, n + 1))}>+</button>
              </span>
            </div>
            <p className="hint" style={{ margin: 0 }}>
              Each rider pays <strong>₹{money(trip.finalFare.total / splitCount)}</strong>
              {splitCount > 1 ? <> · <button type="button" className="coords-copy" onClick={() => void shareOrCopy({ title: 'MetrePi split', text: `Split ₹${money(trip.finalFare?.total ?? 0)} equally: ₹${money((trip.finalFare?.total ?? 0) / splitCount)} each`, url: link })}>share the split</button></> : ' · add riders to share the cost'}
            </p>
          </div>
          <div className="rate-driver">
            <p className="hint">Rate your driver</p>
            <div className="stars">
              {[1, 2, 3, 4, 5].map((n) => (
                <button key={n} type="button" className={n <= (trip.driverRating ?? 0) ? 'on' : ''} onClick={() => onUpdate({ ...trip, driverRating: n })} aria-label={`${n} stars`}>
                  <StarIcon size={22} filled={n <= (trip.driverRating ?? 0)} />
                </button>
              ))}
            </div>
          </div>
          <p className="hint">Tracked GPS distance: {tracked.toFixed(2)} km (fare uses routed {trip.distanceKm.toFixed(2)} km).</p>
          <div className="row">
            {upi ? <a className="btn primary" href={upi}>Pay driver ₹{money(trip.finalFare.total)} via UPI</a> : <p className="hint">Driver hasn't added a UPI ID — pay cash.</p>}
            <button type="button" className="btn" onClick={() => shareOrCopy({ title: 'MetrePi fare', text: `Final fare ₹${money(trip.finalFare?.total ?? 0)} for trip ${trip.id}`, url: link })}>
              Share receipt
            </button>
          </div>
        </>
      )}

      <SosButton tripShareUrl={link} tripId={trip.id} emergencyContact={trip.emergencyContact} onSos={() => { send({ type: 'sos', tripId: trip.id, ts: Date.now(), lat: driverPos?.lat, lng: driverPos?.lng }); onSos?.(); }} />
    </div>
  );
}
