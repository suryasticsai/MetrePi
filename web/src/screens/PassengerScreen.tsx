import { useEffect, useMemo, useRef, useState } from 'react';
import { LocationField } from '../components/LocationField';
import { MapView } from '../components/MapView';
import { QrPanel } from '../components/QrPanel';
import { NegotiationPanel } from '../components/NegotiationPanel';
import { TripPanel } from '../components/TripPanel';
import { ChatPanel } from '../components/ChatPanel';
import { Stepper } from '../components/Stepper';
import { appendMessage, makeMessage, type ChatMessage } from '../lib/chat';
import { DEFAULT_FARE_CONFIG, QR_TTL_MS } from '../lib/constants';
import { calculateFare, clampRate, money, suggestedRateBand } from '../lib/fare';
import { buildInvite, inviteLink } from '../lib/qr';
import { getRoute, type RouteResult } from '../lib/osrm';
import { shareOrCopy } from '../lib/share';
import { reverseGeocode } from '../lib/geocode';
import { applyEvent, createTrip, openingOffer } from '../lib/trip';
import { storage } from '../lib/storage';
import { randomId } from '../lib/ids';
import { FareBreakdownView } from '../components/FareBreakdown';
import { useTripPeer } from '../hooks/useTripPeer';
import type { NegotiationEvent, Place, Trip } from '../lib/types';

export function PassengerScreen() {
  const [pickup, setPickup] = useState<Place | null>(null);
  const [drop, setDrop] = useState<Place | null>(null);
  const [activeTarget, setActiveTarget] = useState<'pickup' | 'drop'>('pickup');
  const [emergencyContact, setEmergencyContact] = useState(storage.getEmergencyContact());
  const [config] = useState(() => storage.getFareConfig(DEFAULT_FARE_CONFIG));

  const [route, setRoute] = useState<RouteResult | null>(null);
  const [routing, setRouting] = useState(false);
  const [routeError, setRouteError] = useState<string | null>(null);

  const [rate, setRate] = useState<string>(String(DEFAULT_FARE_CONFIG.suggestedMaxRate));
  // resume an unfinished ride after a reload
  const [trip, setTrip] = useState<Trip | null>(() => {
    const saved = storage.getTrip();
    return saved && !['COMPLETED', 'CANCELLED', 'EXPIRED'].includes(saved.negotiation.state) ? saved : null;
  });
  const tripRef = useRef<Trip | null>(null);
  tripRef.current = trip;
  const [notice, setNotice] = useState<string | null>(null);
  const [chat, setChat] = useState<ChatMessage[]>([]);
  const [startOtp, setStartOtp] = useState<string | null>(null);
  const startOtpRef = useRef<string | null>(null);
  startOtpRef.current = startOtp;
  const [tick, setTick] = useState(Date.now());

  const [bandMin, bandMax] = suggestedRateBand(config);

  const peer = useTripPeer('passenger', trip?.id ?? null, !!trip);

  useEffect(() => {
    const t = setInterval(() => setTick(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    if (!trip) setRate(String(bandMax));
  }, [bandMax, trip]);

  // start OTP: shown to the passenger, entered by the driver
  useEffect(() => {
    if (trip?.negotiation.state === 'AGREED' && !startOtp) setStartOtp(String(Math.floor(1000 + Math.random() * 9000)));
  }, [trip?.negotiation.state, startOtp]);

  useEffect(() => storage.setEmergencyContact(emergencyContact), [emergencyContact]);
  useEffect(() => { if (trip) storage.setTrip(trip); }, [trip]);

  // wire incoming P2P messages
  useEffect(() => {
    if (!trip || !peer.ready) return;
    peer.onMessage((msg) => {
      const cur = tripRef.current;
      if (!cur) return;
      if (msg.tripId !== cur.id) return;
      switch (msg.type) {
        case 'hello': {
          let next = applyEvent(cur, { type: 'DRIVER_JOIN' }, config);
          next = { ...next, driver: { name: msg.name ?? 'Driver', vehicleNo: '', licenceNo: '', kycStatus: 'unverified' } };
          const opening = openingOffer(next, config);
          next = applyEvent(next, { type: 'OFFER', actor: 'passenger', perKmRate: opening }, config);
          setTrip(next);
          peer.send({ type: 'offer', perKmRate: opening, round: next.negotiation.offers.length, tripId: cur.id });
          break;
        }
        case 'counter': setTrip(applyEvent(cur, { type: 'COUNTER', actor: 'driver', perKmRate: msg.perKmRate }, config)); break;
        case 'accept': setTrip(applyEvent(cur, { type: 'ACCEPT', actor: 'driver' }, config)); break;
        case 'cancel': setTrip(applyEvent(cur, { type: 'CANCEL' }, config)); break;
        case 'location': {
          const pings = [...cur.pings, { lat: msg.lat, lng: msg.lng, ts: msg.ts, accuracy: msg.accuracy }];
          setTrip({ ...cur, pings });
          break;
        }
        case 'sos': setNotice('SOS received from the driver.'); break;
        case 'startRequest': {
          if (startOtpRef.current && msg.otp === startOtpRef.current) {
            setTrip(applyEvent(cur, { type: 'START_TRIP' }, config));
            peer.send({ type: 'start', tripId: cur.id, ts: Date.now() });
          } else {
            peer.send({ type: 'startError', tripId: cur.id, reason: 'Wrong OTP. Ask the passenger again.' });
          }
          break;
        }
        case 'chat':
          setChat((list) => appendMessage(list, { id: `${msg.ts}_${msg.role}`, role: msg.role, name: msg.name, text: msg.text, ts: msg.ts }));
          break;
        default: break;
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trip?.id, peer.ready, peer, config]);

  useEffect(() => {
    if (trip && peer.peerId && trip.peerId !== peer.peerId) setTrip((cur) => (cur ? { ...cur, peerId: peer.peerId ?? undefined } : cur));
  }, [peer.peerId, trip]);

  async function calculateRoute() {
    if (!pickup || !drop) { setRouteError('Choose both pickup and drop locations.'); return; }
    setRouting(true); setRouteError(null);
    try { setRoute(await getRoute(pickup, drop)); }
    catch (e) { setRouteError(e instanceof Error ? e.message : 'Routing failed'); }
    finally { setRouting(false); }
  }

  function createRide() {
    if (!pickup || !drop || !route) return;
    const perKmOffer = clampRate(Number(rate) || bandMax, config);
    const t = createTrip({
      pickup,
      drop,
      distanceKm: route.distanceKm,
      routeGeometry: route.geometry,
      routeDurationSec: route.durationSec,
      perKmOffer,
      suggestedRate: perKmOffer,
      emergencyContact,
      config,
    });
    setTrip(t);
    setNotice(null);
  }

  function onNegotiationEvent(e: NegotiationEvent) {
    const cur = tripRef.current;
    if (!cur) return;
    const next = applyEvent(cur, e, config);
    setTrip(next);
    if (e.type === 'COUNTER') peer.send({ type: 'counter', perKmRate: e.perKmRate, round: next.negotiation.offers.length, tripId: cur.id });
    else if (e.type === 'ACCEPT') peer.send({ type: 'accept', perKmRate: next.agreedRate ?? 0, tripId: cur.id });
    else if (e.type === 'CANCEL') peer.send({ type: 'cancel', tripId: cur.id });
  }

  function simulateDriver() {
    setTrip((cur) => {
      if (!cur) return cur;
      let next = applyEvent(cur, { type: 'DRIVER_JOIN' }, config);
      next = { ...next, driver: { name: 'Demo Driver', vehicleNo: 'KA-01-AB-1234', licenceNo: '', upiId: 'demodriver@upi', kycStatus: 'unverified', rating: 4.7 } };
      if (next.negotiation.state === 'DRIVER_JOINED') {
        const opening = openingOffer(next, config);
        next = applyEvent(next, { type: 'OFFER', actor: 'passenger', perKmRate: opening }, config);
      }
      if (next.negotiation.state === 'OFFERED') next = applyEvent(next, { type: 'ACCEPT', actor: 'driver' }, config);
      return next;
    });
  }

  function refreshQr() {
    setTrip((cur) => (cur ? { ...cur, createdAt: Date.now(), expiresAt: Date.now() + QR_TTL_MS, qrToken: randomId(12) } : cur));
    setNotice('New QR generated.');
  }

  function resetRide() {
    storage.setTrip(null);
    setTrip(null);
    setChat([]);
    setStartOtp(null);
    setNotice(null);
    setRoute(null);
  }

  const state = trip?.negotiation.state;
  const agreed = state === 'AGREED' || state === 'IN_PROGRESS' || state === 'COMPLETED';
  const qrLeft = trip ? Math.max(0, Math.ceil((trip.expiresAt - tick) / 1000)) : 0;

  const qrValue = useMemo(() => (trip ? inviteLink(buildInvite(trip, trip.peerId ?? peer.peerId ?? undefined)) : ''), [trip, peer.peerId]);

  const mapMarkers = useMemo(() => {
    const m = [];
    if (pickup) m.push({ ...pickup, kind: 'pickup' as const, label: `Pickup: ${pickup.label}` });
    if (drop) m.push({ ...drop, kind: 'drop' as const, label: `Drop: ${drop.label}` });
    return m;
  }, [pickup, drop]);

  // ----------------------------- ride view -----------------------------
  if (trip) {
    const est = calculateFare(trip.distanceKm, trip.agreedRate ?? trip.suggestedRate, config);
    return (
      <div className="screen">
        {notice && <div className="banner">{notice}</div>}
        <Stepper state={trip.negotiation.state} />

        <div className="card ride-summary">
          <div className="trip-head">
            <h2>Ride request</h2>
            <span className={`conn ${peer.ready ? 'ok' : ''}`}><i />{peer.ready ? 'Realtime on' : 'Connecting…'}</span>
          </div>
          <div className="route-line"><span className="dot start" /><span>{trip.pickup.label}</span></div>
          <div className="route-line"><span className="dot end" /><span>{trip.drop.label}</span></div>
          <div className="stat-chips">
            <div><b>{trip.distanceKm.toFixed(1)} km</b><span>Distance</span></div>
            <div><b>₹{money(trip.agreedRate ?? trip.suggestedRate)}/km</b><span>Per km</span></div>
            <div><b>₹{money(est.total)}</b><span>Estimate</span></div>
            <div><b>{Math.round((trip.routeDurationSec ?? 0) / 60) || '~'} min</b><span>Time</span></div>
          </div>
          {trip.driver && (
            <div className="driver-mini">
              <span className="driver-av">{(trip.driver.name || 'D').slice(0, 2).toUpperCase()}</span>
              <div><b>{trip.driver.name}</b><div className="hint">{trip.driver.vehicleNo || 'Vehicle'} {trip.driver.rating ? `· ${trip.driver.rating} rating` : ''}</div></div>
            </div>
          )}
          {peer.error && <p className="hint error">Realtime: {peer.error}. You can still share the link and negotiate manually.</p>}
        </div>

        {!agreed && state !== 'CANCELLED' && state !== 'EXPIRED' && (
          <div className="card">
            <div className="trip-head"><h3>Let a driver scan</h3><span className="pill warn">{qrLeft > 0 ? `${Math.floor(qrLeft / 60)}:${String(qrLeft % 60).padStart(2, '0')} left` : 'QR expired'}</span></div>
            {qrLeft > 0 ? <QrPanel value={qrValue} caption="Single-use QR · scan with any camera" size={220} /> : <p className="hint">Your QR expired for safety. Generate a new one to continue.</p>}
            <div className="row">
              <button type="button" className="btn" onClick={() => shareOrCopy({ title: 'MetrePi ride', text: 'Scan to join my MetrePi ride', url: qrValue })}>Share link</button>
              <button type="button" className="btn ghost" onClick={refreshQr}>Refresh QR</button>
            </div>
            <button type="button" className="btn ghost" onClick={simulateDriver}>Simulated driver (single device demo)</button>
          </div>
        )}

        {state !== 'CANCELLED' && state !== 'EXPIRED' && !agreed && (
          <NegotiationPanel negotiation={trip.negotiation} actor="passenger" onEvent={onNegotiationEvent} rateFloor={config.rateFloor} rateCeiling={config.rateCeiling} />
        )}

        {state === 'AGREED' && (
          <div className="card">
            <h3>Fare agreed · ₹{money(trip.agreedRate ?? 0)}/km</h3>
            {trip.driver && <p className="hint">Driver: {trip.driver.name} · {trip.driver.vehicleNo}</p>}
            <FareBreakdownView fare={est} />
            <div className="otp-card">
              <p className="hint">Share this OTP with the driver. The ride starts when they enter it.</p>
              <div className="start-otp">{startOtp ?? '----'}</div>
            </div>
            <button type="button" className="btn danger" onClick={() => onNegotiationEvent({ type: 'CANCEL' })}>Cancel before start</button>
          </div>
        )}

        {(state === 'IN_PROGRESS' || state === 'COMPLETED') && (
          <TripPanel trip={trip} role="passenger" config={config} onUpdate={setTrip} send={peer.send} shareUrl={qrValue} />
        )}

        {(state === 'CANCELLED' || state === 'EXPIRED') && (
          <div className="card">
            <h3>{state === 'CANCELLED' ? 'Ride cancelled' : 'Request expired'}</h3>
            <button type="button" className="btn primary" onClick={resetRide}>Start over</button>
          </div>
        )}

        {!['CANCELLED', 'EXPIRED', 'COMPLETED'].includes(state ?? '') && (
          <ChatPanel myRole="passenger" messages={chat} disabled={!peer.ready} onSend={(text) => {
            const msg = makeMessage('passenger', storage.getPassengerName() || 'Passenger', text);
            setChat((list) => appendMessage(list, msg));
            peer.send({ type: 'chat', tripId: trip.id, role: 'passenger', name: msg.name, text: msg.text, ts: msg.ts });
          }} />
        )}

        {state === 'COMPLETED' && (
          <button type="button" className="btn primary" onClick={resetRide}>New ride</button>
        )}
      </div>
    );
  }

  // ----------------------- setup (no ride yet) -----------------------
  const preview = route ? calculateFare(route.distanceKm, Number(rate) || bandMax, config) : null;
  return (
    <div className="screen">
      <div className="card">
        <h2>Where to?</h2>
        <p className="hint">Agree a fair per-km rate with a nearby auto driver. No commission. Cash or UPI direct.</p>

        <LocationField label="Pickup" value={pickup} allowGps placeholder="Your location" onChange={(p) => setPickup(p)} />
        <LocationField label="Drop" value={drop} placeholder="Destination" onChange={(p) => setDrop(p)} />

        <MapView
          center={pickup ?? drop ?? { lat: 16.3067, lng: 80.4365 }}
          markers={mapMarkers}
          route={route?.geometry}
          height={320}
          onPick={async (p) => {
            const label = await reverseGeocode(p.lat, p.lng);
            if (activeTarget === 'pickup') setPickup({ ...p, label }); else setDrop({ ...p, label });
          }}
        />
        <div className="row small">
          <button type="button" className={`chip ${activeTarget === 'pickup' ? 'on' : ''}`} onClick={() => setActiveTarget('pickup')}>Tap map → pickup</button>
          <button type="button" className={`chip ${activeTarget === 'drop' ? 'on' : ''}`} onClick={() => setActiveTarget('drop')}>Tap map → drop</button>
        </div>

        <label className="field-label">Emergency contact (for SOS + trip share)</label>
        <input type="tel" value={emergencyContact} placeholder="e.g. +91…" onChange={(e) => setEmergencyContact(e.target.value)} />

        <button type="button" className="btn primary" disabled={!pickup || !drop || routing} onClick={calculateRoute}>
          {routing ? 'Calculating route…' : 'Calculate route'}
        </button>
        {routing && <div className="progress-bar" aria-label="Calculating route"><i style={{ width: '65%' }} /></div>}
        {routeError && <p className="hint error">{routeError}</p>}
      </div>

      {route && preview && (
        <div className="card">
          <h3>Fare estimate</h3>
          <p className="hint">
            {route.distanceKm.toFixed(2)} km{route.durationSec ? ` · ~${Math.round(route.durationSec / 60)} min` : ''}
            {route.source === 'straight-line' && ' (straight-line estimate; routing unavailable)'}
          </p>

          <label className="field-label">Your per-km offer · ₹{money(config.rateFloor)}–₹{money(config.rateCeiling)}</label>
          <div className="rate-adjust">
            <button type="button" className="adj-btn" aria-label="Decrease rate" onClick={() => setRate(String(Math.max(config.rateFloor, +(Number(rate) - 0.5).toFixed(1))))}>−</button>
            <div className="rate-mid">
              <div className="rate-big">₹{money(Number(rate) || 0)}<small>/km</small></div>
              <input
                type="range"
                min={config.rateFloor}
                max={config.rateCeiling}
                step={0.5}
                value={Math.min(config.rateCeiling, Math.max(config.rateFloor, Number(rate) || config.suggestedMinRate))}
                onChange={(e) => setRate(e.target.value)}
                aria-label="Per-km rate"
              />
              <div className="rate-scale"><span>₹{money(config.rateFloor)}</span><span>₹{money(config.rateCeiling)}</span></div>
            </div>
            <button type="button" className="adj-btn" aria-label="Increase rate" onClick={() => setRate(String(Math.min(config.rateCeiling, +(Number(rate) + 0.5).toFixed(1))))}>+</button>
          </div>
          <p className="hint">Suggested band: ₹{money(bandMin)}–₹{money(bandMax)}/km.</p>

          <FareBreakdownView fare={preview} />

          <button type="button" className="btn primary" onClick={createRide}>Create ride + QR</button>
        </div>
      )}

      <p className="disclaimer">
        MetrePi is a fare-agreement &amp; distance-estimation tool, not a fare-setting service. Auto fares are regulated in many Indian states; check local rules. Not legal advice.
      </p>
    </div>
  );
}
