import { useEffect, useMemo, useRef, useState } from 'react';
import { QrScanner } from '../components/QrScanner';
import { MapView } from '../components/MapView';
import { NegotiationPanel } from '../components/NegotiationPanel';
import { TripPanel } from '../components/TripPanel';
import { ChatPanel } from '../components/ChatPanel';
import { Stepper } from '../components/Stepper';
import { appendMessage, makeMessage, type ChatMessage } from '../lib/chat';
import { DEFAULT_FARE_CONFIG } from '../lib/constants';
import { calculateFare, money } from '../lib/fare';
import { isInviteFresh, parseInvite } from '../lib/qr';
import { applyEvent } from '../lib/trip';
import { storage } from '../lib/storage';
import { CameraIcon } from '../components/Icons';
import { useTripPeer } from '../hooks/useTripPeer';
import type { DriverProfile, NegotiationEvent, Place, Trip, TripInvite } from '../lib/types';

export function DriverScreen() {
  const [profile, setProfile] = useState<DriverProfile>(
    () =>
      storage.getDriver() ?? {
        name: '',
        vehicleNo: '',
        licenceNo: '',
        upiId: '',
        kycStatus: 'captured',
      },
  );
  const [scanning, setScanning] = useState(false);
  const [paste, setPaste] = useState('');
  const [invite, setInvite] = useState<TripInvite | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);
  const [trip, setTrip] = useState<Trip | null>(null);
  const tripRef = useRef<Trip | null>(null);
  tripRef.current = trip;
  const [config] = useState(() => storage.getFareConfig(DEFAULT_FARE_CONFIG));
  const [notice, setNotice] = useState<string | null>(null);
  const [chat, setChat] = useState<ChatMessage[]>([]);
  const [otpInput, setOtpInput] = useState('');
  const [otpError, setOtpError] = useState<string | null>(null);

  // persist profile
  useEffect(() => {
    storage.setDriver(profile);
  }, [profile]);

  const peer = useTripPeer('driver', trip?.id ?? invite?.tripId ?? null, !!invite);

  // If we arrived via a shared link hash, parse it.
  useEffect(() => {
    function fromHash() {
      const m = window.location.hash.match(/[#&]trip=([^&]+)/);
      if (m?.[1]) {
        const inv = parseInvite(`#trip=${m[1]}`);
        if (inv) acceptInvite(inv);
      }
    }
    fromHash();
    window.addEventListener('hashchange', fromHash);
    return () => window.removeEventListener('hashchange', fromHash);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function acceptInvite(inv: TripInvite) {
    if (!isInviteFresh(inv)) {
      setScanError('This QR has expired. Ask the passenger for a new one.');
      return;
    }
    setInvite(inv);
    setScanError(null);
    setScanning(false);
    // Build local trip mirror
    const pickup: Place = inv.pickup;
    const drop: Place = inv.drop;
    const localTrip: Trip = {
      id: inv.tripId,
      qrToken: inv.qrToken,
      createdAt: inv.createdAt,
      expiresAt: inv.expiresAt,
      pickup,
      drop,
      distanceKm: inv.distanceKm,
      routeGeometry: inv.routeGeometry,
      routeDurationSec: inv.routeDurationSec,
      suggestedRate: inv.suggestedRate,
      negotiation: { state: 'DRIVER_JOINED', rounds: 0, offers: [] },
      pings: [],
      peerId: inv.peerId,
      driver: { ...profile },
    };
    setTrip(localTrip);
    setNotice(null);
  }

  function onScan(raw: string) {
    const inv = parseInvite(raw);
    if (!inv) {
      setScanError('Not a MetrePi QR. Try again.');
      return;
    }
    acceptInvite(inv);
  }

  // connect P2P once peer ready + invite has peerId
  const connectedRef = useRef(false);
  useEffect(() => {
    if (!peer.ready || !invite?.peerId || connectedRef.current) return;
    connectedRef.current = true;
    void peer.connectTo(invite.peerId).then((ok) => {
      if (ok) peer.send({ type: 'hello', role: 'driver', name: profile.name || 'Driver', tripId: invite.tripId });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [peer.ready, invite?.peerId]);

  // incoming P2P
  useEffect(() => {
    if (!peer.ready) return;
    peer.onMessage((msg) => {
      const cur = tripRef.current;
      if (!cur || msg.tripId !== cur.id) return;
      switch (msg.type) {
        case 'offer':
          setTrip(applyEvent(cur, { type: 'OFFER', actor: 'passenger', perKmRate: msg.perKmRate }, config));
          break;
        case 'counter':
          setTrip(applyEvent(cur, { type: 'COUNTER', actor: 'passenger', perKmRate: msg.perKmRate }, config));
          break;
        case 'accept':
          setTrip(applyEvent(cur, { type: 'ACCEPT', actor: 'passenger' }, config));
          break;
        case 'cancel':
          setTrip(applyEvent(cur, { type: 'CANCEL' }, config));
          setNotice('Passenger cancelled.');
          break;
        case 'start':
          setTrip(applyEvent(cur, { type: 'START_TRIP' }, config));
          break;
        case 'end': {
          const agreed = cur.agreedRate ?? cur.suggestedRate;
          const finalFare = calculateFare(cur.distanceKm, agreed, config);
          setTrip({ ...applyEvent(cur, { type: 'END_TRIP' }, config), endedAt: Date.now(), finalFare });
          break;
        }
        case 'location': {
          // passenger sharing location (rare); ignore for driver rendering
          break;
        }
        case 'sos':
          setNotice('SOS from passenger!');
          break;
        case 'startRequest': {
          // driver-side: passenger wants to start. They need to enter OTP.
          setNotice(`OTP ${msg.otp} from passenger`);
          setOtpError('');
          break;
        }
        case 'chat':
          setChat((list) => appendMessage(list, { id: `${msg.ts}_${msg.role}`, role: msg.role, name: msg.name, text: msg.text, ts: msg.ts }));
          break;
        default:
          break;
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [peer.ready, peer, config]);

  function onNegotiationEvent(e: NegotiationEvent) {
    const cur = tripRef.current;
    if (!cur) return;
    const next = applyEvent(cur, e, config);
    setTrip(next);
    if (e.type === 'COUNTER') peer.send({ type: 'counter', perKmRate: e.perKmRate, round: next.negotiation.offers.length, tripId: cur.id });
    else if (e.type === 'ACCEPT') peer.send({ type: 'accept', perKmRate: next.agreedRate ?? 0, tripId: cur.id });
    else if (e.type === 'CANCEL') peer.send({ type: 'cancel', tripId: cur.id });
  }

  // Sync my profile into trip for fare/UPI/trip display.
  useEffect(() => {
    setTrip((cur) => (cur ? { ...cur, driver: { ...profile } } : cur));
  }, [profile]);

  const state = trip?.negotiation.state;
  const agreed = state === 'AGREED' || state === 'IN_PROGRESS' || state === 'COMPLETED';

  const driverMarkers = useMemo(() => {
    if (!trip) return [];
    return [
      { ...trip.pickup, kind: 'pickup' as const, label: 'Pickup' },
      { ...trip.drop, kind: 'drop' as const, label: 'Drop' },
    ];
  }, [trip]);

  // ----------------------------- profile -----------------------------
  const profileCard = (
    <div className="card">
      <h3>Driver profile</h3>
      <p className="hint">KYC fields captured here; verification is a server-side step in production. Never a realtime peer id.</p>
      <label className="field-label">Name</label>
      <input value={profile.name} onChange={(e) => setProfile((p) => ({ ...p, name: e.target.value }))} placeholder="Your name" />
      <label className="field-label">Vehicle registration</label>
      <input value={profile.vehicleNo} onChange={(e) => setProfile((p) => ({ ...p, vehicleNo: e.target.value }))} placeholder="KA-01-AB-1234" />
      <label className="field-label">Vehicle model</label>
      <input value={profile.vehicleModel ?? ''} onChange={(e) => setProfile((p) => ({ ...p, vehicleModel: e.target.value }))} placeholder="Auto / Tata Ace" />
      <label className="field-label">Licence no (optional)</label>
      <input value={profile.licenceNo ?? ''} onChange={(e) => setProfile((p) => ({ ...p, licenceNo: e.target.value }))} placeholder="DL-…" />
      <label className="field-label">UPI ID (to receive payment)</label>
      <input value={profile.upiId ?? ''} onChange={(e) => setProfile((p) => ({ ...p, upiId: e.target.value }))} placeholder="name@upi" />
    </div>
  );

  // ----------------------------- trip view -----------------------------
  if (trip && invite) {
    return (
      <div className="screen">
        {notice && <div className="banner">{notice}</div>}
        <Stepper state={trip.negotiation.state} />
        <div className="card">
          <div className="trip-head">
            <h2>Ride from passenger</h2>
            <span className={`chip chip-live${peer.ready ? ' ok' : ''}`}><i></i> {peer.ready ? 'Live' : 'Connecting…'}</span>
          </div>
          <p className="hint">{trip.pickup.label} → {trip.drop.label}</p>
          <p className="hint">{trip.distanceKm.toFixed(2)} km · suggested ₹{money(trip.suggestedRate)}/km</p>
          <MapView center={trip.pickup} markers={driverMarkers} route={trip.routeGeometry} height={220} />
          {peer.error && <p className="hint error">Realtime: {peer.error}. Counter-offers may not reach the passenger live.</p>}
        </div>

        {!agreed && state !== 'CANCELLED' && state !== 'EXPIRED' && (
          <NegotiationPanel
            negotiation={trip.negotiation}
            actor="driver"
            onEvent={onNegotiationEvent}
            rateFloor={config.rateFloor}
            rateCeiling={config.rateCeiling}
          />
        )}

        {state === 'AGREED' && (
          <div className="card">
            <h3>Agreed ₹{money(trip.agreedRate ?? 0)}/km</h3>
            <p className="hint">Ask the passenger for the 4-digit start OTP.</p>
            <label className="field-label">Passenger OTP</label>
            <input value={otpInput} onChange={(e) => setOtpInput(e.target.value.replace(/\D/g, '').slice(0, 4))} inputMode="numeric" maxLength={4} placeholder="4-digit OTP" />
            {otpError && <p className="hint error">{otpError}</p>}
            <div className="row">
              <button type="button" className="btn primary" disabled={otpInput.length !== 4} onClick={() => peer.send({ type: 'startRequest', tripId: trip.id, otp: otpInput })}>Start trip</button>
              <button type="button" className="btn danger" onClick={() => onNegotiationEvent({ type: 'CANCEL' })}>Cancel</button>
            </div>
          </div>
        )}

        {(state === 'IN_PROGRESS' || state === 'COMPLETED') && (
          <TripPanel trip={trip} role="driver" config={config} onUpdate={setTrip} send={peer.send} />
        )}

        {(state === 'CANCELLED' || state === 'EXPIRED') && (
          <button type="button" className="btn primary" onClick={() => { setTrip(null); setInvite(null); connectedRef.current = false; }}>Back</button>
        )}

        {!['CANCELLED', 'EXPIRED'].includes(state ?? '') && (
          <ChatPanel myRole="driver" messages={chat} disabled={!peer.ready} onSend={(text) => {
            const msg = makeMessage('driver', profile.name || 'Driver', text);
            setChat((list) => appendMessage(list, msg));
            peer.send({ type: 'chat', tripId: trip.id, role: 'driver', name: msg.name, text: msg.text, ts: msg.ts });
          }} />
        )}
      </div>
    );
  }

  // ------------------------------ scan ------------------------------
  return (
    <div className="screen">
      {profileCard}

      <div className="card">
        <h3>Scan passenger QR</h3>
        {scanning ? (
          <QrScanner onResult={onScan} />
        ) : (
          <button type="button" className="btn primary" onClick={() => setScanning(true)}><CameraIcon size={16} /> Scan QR</button>
        )}
        {scanning && <button type="button" className="btn ghost" onClick={() => setScanning(false)}>Stop camera</button>}

        <label className="field-label">…or paste the ride link</label>
        <div className="field-row">
          <input value={paste} onChange={(e) => setPaste(e.target.value)} placeholder="https://…/#trip=… or raw QR" />
          <button type="button" className="btn" onClick={() => onScan(paste)}>Join</button>
        </div>
        {scanError && <p className="hint error">{scanError}</p>}
      </div>

      <p className="disclaimer">
        ⚠️ Confirm local meter/fare rules. MetrePi is a fare-agreement &amp; distance-estimation tool, not a fare-setting service. You keep 100% of fare; payment is direct. Not legal advice.
      </p>
    </div>
  );
}