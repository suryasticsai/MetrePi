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
import { isInviteFresh } from '../lib/qr';
import { applyEvent } from '../lib/trip';
import { storage } from '../lib/storage';
import { CameraIcon, AlertIcon } from '../components/Icons';
import { useTripPeer } from '../hooks/useTripPeer';
import { api, getToken, getUser, isConfigured } from '../lib/api';
import { buildCompactInviteLink, parseScannedQr } from '../lib/sharelink';
import { shareOrCopy } from '../lib/share';
import { usePresence } from '../hooks/usePresence';
import { toPresenceMarkers } from '../lib/presence';
import { getRoute } from '../lib/osrm';
import { reverseGeocode } from '../lib/geocode';
import { mergeBackendMessages, mergeBackendRide, mergePings } from '../lib/backendSync';
import { pushNotification } from '../lib/notifications';
import { BusyButton, RefreshButton } from '../components/ui';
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
  // Restore a live ride after browser close/reopen (same freshness rules as passenger).
  const restored = (() => {
    const inv = storage.getDriverInvite();
    const tr = storage.getDriverTrip();
    const live = (t: Trip | null) => !!t && !['COMPLETED', 'CANCELLED', 'EXPIRED'].includes(t.negotiation.state)
      && Date.now() - t.createdAt < 2 * 60 * 60 * 1000 && (t.expiresAt > Date.now() || t.negotiation.state === 'IN_PROGRESS');
    return inv && tr && live(tr) ? { invite: inv, trip: tr } : null;
  })();
  const [invite, setInvite] = useState<TripInvite | null>(restored?.invite ?? null);
  const [scanError, setScanError] = useState<string | null>(null);
  const [trip, setTrip] = useState<Trip | null>(restored?.trip ?? null);
  const tripRef = useRef<Trip | null>(null);
  tripRef.current = trip;
  const [config] = useState(() => storage.getFareConfig(DEFAULT_FARE_CONFIG));
  const [notice, setNotice] = useState<string | null>(null);
  const [chat, setChat] = useState<ChatMessage[]>(() => (restored?.trip ? storage.getChat(restored.trip.id) : []));
  const [otpInput, setOtpInput] = useState('');
  const [otpError, setOtpError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [ending, setEnding] = useState(false);
  const [syncTick, setSyncTick] = useState(0);
  const [syncing, setSyncing] = useState(false);
  const endLoggedRef = useRef<string | null>(null);
  const lastOfferIdRef = useRef<string | null>(null);
  const lastPingSaveRef = useRef(0);
  const myDriverIdRef = useRef<string>('');

  const driverName = profile.name || getUser()?.name || 'Driver';
  const { entries: presenceEntries, me: presenceMe } = usePresence();
  const buzz = () => { try { navigator.vibrate?.(60); } catch { /* unsupported */ } };

  // persist profile
  useEffect(() => {
    storage.setDriver(profile);
  }, [profile]);

  // Persist the live ride so reopening the browser returns to the same screen.
  useEffect(() => {
    if (trip && ['CANCELLED', 'EXPIRED'].includes(trip.negotiation.state)) {
      storage.setDriverTrip(null); storage.setDriverInvite(null);
    } else {
      storage.setDriverTrip(trip);
      storage.setDriverInvite(invite);
    }
  }, [trip, invite]);
  useEffect(() => {
    if (trip) storage.setChat(trip.id, chat);
  }, [trip?.id, chat]);

  // Prefill from the signed-in driver account (KYC record) when available.
  useEffect(() => {
    if (!isConfigured() || !getToken()) return;
    let alive = true;
    api.me().then((me) => {
      if (!alive || !me.driver) return;
      const d = me.driver;
      myDriverIdRef.current = d.id || '';
      setProfile((p) => ({
        ...p,
        name: p.name || d.name || '',
        vehicleNo: p.vehicleNo || d.vehicleNo || '',
        vehicleModel: p.vehicleModel || d.vehicleModel || '',
        licenceNo: p.licenceNo || d.licenseNo || d.licenceNo || '',
        upiId: p.upiId || d.upiId || '',
      }));
    }).catch(() => { /* guest driver flow still works */ });
    return () => { alive = false; };
  }, []);

  const peer = useTripPeer('driver', trip?.id ?? invite?.tripId ?? null, !!invite);

  // If we arrived via a shared link hash, parse it (web + compact backend links).
  useEffect(() => {
    function fromHash() {
      const parsed = parseScannedQr(window.location.href);
      if (parsed.kind === 'trip' || parsed.kind === 'request') acceptInvite(parsed.invite);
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
      backendId: inv.backendId || (inv.tripId.startsWith('ride_') ? inv.tripId : undefined),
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
    // Compact QRs carry no route geometry (keeps the code scannable) — refetch
    // the shortest route from coordinates so the map still draws the real road.
    // Compact QRs truncate long labels — complete them from coordinates.
    if ((pickup.label.endsWith('…') || drop.label.endsWith('…')) && pickup.lat && drop.lat) {
      void (async () => {
        const [pl, dl] = await Promise.all([
          pickup.label.endsWith('…') ? reverseGeocode(pickup.lat, pickup.lng).catch(() => pickup.label) : pickup.label,
          drop.label.endsWith('…') ? reverseGeocode(drop.lat, drop.lng).catch(() => drop.label) : drop.label,
        ]);
        setTrip((cur) => (cur && cur.id === inv.tripId
          ? { ...cur, pickup: { ...cur.pickup, label: pl }, drop: { ...cur.drop, label: dl } }
          : cur));
      })();
    }
    if (!inv.routeGeometry && pickup.lat && drop.lat) {
      void getRoute(pickup, drop).then((r) => {
        setTrip((cur) => (cur && cur.id === inv.tripId && !cur.routeGeometry
          ? {
              ...cur,
              routeGeometry: r.geometry,
              routeDurationSec: r.durationSec,
              distanceKm: cur.distanceKm || r.distanceKm,
              routeAlternatives: [{ distanceKm: r.distanceKm, durationSec: r.durationSec, geometry: r.geometry }, ...(r.alternatives ?? [])],
            }
          : cur));
      }).catch(() => { /* dashed connector fallback remains */ });
    }
  }

  function onScan(raw: string) {
    const parsed = parseScannedQr(raw);
    if (parsed.kind === 'trip' || parsed.kind === 'request') {
      if (/[?&]view=1/.test(raw)) {
        setScanError('That is a view-only tracking link. Ask the passenger for the ride QR to negotiate.');
        return;
      }
      acceptInvite(parsed.invite);
      return;
    }
    if (parsed.kind === 'driver') {
      setScanError(`That is ${parsed.driver.name}'s driver profile QR, not a ride request. Ask the passenger for a ride QR.`);
      return;
    }
    setScanError('Not a MetrePi QR. Try again.');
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
        case 'offer': {
          setTrip(applyEvent(cur, { type: 'OFFER', actor: 'passenger', perKmRate: msg.perKmRate }, config));
          postAction('passenger', 'Passenger', `Passenger offered ₹${money(msg.perKmRate)}/km`);
          break;
        }
        case 'counter': {
          setTrip(applyEvent(cur, { type: 'COUNTER', actor: 'passenger', perKmRate: msg.perKmRate }, config));
          postAction('passenger', 'Passenger', `Passenger countered ₹${money(msg.perKmRate)}/km`);
          pushNotification('Passenger countered', `Passenger offered ₹${money(msg.perKmRate)}/km.`, 'ride', cur.backendId || cur.id);
          break;
        }
        case 'accept': {
          const agreedRate = cur.negotiation.currentOffer?.perKmRate ?? msg.perKmRate;
          const next = applyEvent(cur, { type: 'ACCEPT', actor: 'passenger' }, config);
          setTrip({ ...next, agreedRate: next.negotiation.agreedRate ?? agreedRate });
          buzz();
          postAction('passenger', 'Passenger', `Passenger approved ₹${money(agreedRate)}/km`);
          pushNotification('Fare agreed', `Passenger approved ₹${money(agreedRate)}/km. Enter the start OTP to begin.`, 'ride', cur.backendId || cur.id);
          break;
        }
        case 'cancel':
          setTrip(applyEvent(cur, { type: 'CANCEL' }, config));
          setNotice('Passenger cancelled.');
          postAction('passenger', 'Passenger', 'Passenger cancelled the ride');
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
        case 'route': {
          setTrip((c) => (c ? { ...c, distanceKm: msg.distanceKm, routeGeometry: msg.geometry ?? c.routeGeometry, routeDurationSec: msg.durationSec ?? c.routeDurationSec } : c));
          postAction('passenger', 'Passenger', `Passenger adjusted the route to ${msg.distanceKm.toFixed(1)} km`);
          break;
        }
        case 'chat': {
          const incomingId = msg.id || `${msg.ts}_${msg.role}`;
          setChat((list) => (list.some((m) => m.id === incomingId) ? list : appendMessage(list, { id: incomingId, role: msg.role, name: msg.name, text: msg.text, ts: msg.ts })));
          break;
        }
        default:
          break;
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [peer.ready, peer, config]);

  /** Post an action line (approve/counter/cancel) to chat with sender name + role. */
  function postAction(role: 'passenger' | 'driver', name: string, text: string) {
    const cur = tripRef.current;
    const msg = makeMessage(role, name, text);
    setChat((list) => appendMessage(list, msg));
    if (cur) {
      peer.send({ type: 'chat', tripId: cur.id, role, name: msg.name, text: msg.text, ts: msg.ts, id: msg.id });
      const bid = cur.backendId;
      if (bid && isConfigured()) void api.sendMessage({ rideId: bid, text: msg.text, by: role, name: msg.name, id: msg.id }).catch(() => {});
    }
    return msg;
  }

  function onNegotiationEvent(e: NegotiationEvent) {
    const cur = tripRef.current;
    if (!cur) return;
    let next = applyEvent(cur, e, config);
    if (e.type === 'ACCEPT') next = { ...next, agreedRate: next.negotiation.agreedRate ?? next.agreedRate };
    setTrip(next);
    const bid = cur.backendId;
    const backendOffer = (kind: string, offerRate: number) => {
      if (!bid || !isConfigured()) return;
      void api.sendOffer(bid, offerRate, kind, cur.qrToken).catch(() => {});
      void api.logEvent('negotiation_' + kind, { rideId: bid, rate: offerRate, by: 'driver', name: driverName }).catch(() => {});
    };
    if (e.type === 'OFFER') {
      peer.send({ type: 'offer', perKmRate: e.perKmRate, round: next.negotiation.offers.length, tripId: cur.id });
      postAction('driver', driverName, `${driverName} (Driver) offered ₹${money(e.perKmRate)}/km`);
      backendOffer('counter', e.perKmRate);
    } else if (e.type === 'COUNTER') {
      peer.send({ type: 'counter', perKmRate: e.perKmRate, round: next.negotiation.offers.length, tripId: cur.id });
      postAction('driver', driverName, `${driverName} (Driver) countered ₹${money(e.perKmRate)}/km`);
      backendOffer('counter', e.perKmRate);
    } else if (e.type === 'ACCEPT') {
      const agreed = next.agreedRate ?? next.negotiation.agreedRate ?? 0;
      buzz();
      peer.send({ type: 'accept', perKmRate: agreed, tripId: cur.id });
      postAction('driver', driverName, `${driverName} (Driver) approved ₹${money(agreed)}/km`);
      backendOffer('approve', agreed);
    } else if (e.type === 'CANCEL') {
      const preAgreement = !['AGREED', 'IN_PROGRESS', 'COMPLETED'].includes(cur.negotiation.state);
      peer.send({ type: 'cancel', tripId: cur.id });
      if (preAgreement) {
        // Declining only passes the ride to other drivers — passenger stays live.
        postAction('driver', driverName, `${driverName} (Driver) declined — ride passed to other drivers`);
        backendOffer('decline', cur.agreedRate ?? cur.suggestedRate);
        setNotice('You declined. The passenger can still get another driver — refer this ride to a nearby friend from the trip card, or scan another QR.');
        setTimeout(() => { setTrip(null); setInvite(null); connectedRef.current = false; }, 900);
      } else {
        postAction('driver', driverName, `${driverName} (Driver) cancelled the ride`);
        backendOffer('reject', cur.agreedRate ?? cur.suggestedRate);
      }
    }
  }

  // Backend sync: poll offers/messages/GPS for synced rides (also the fallback when PeerJS is blocked).
  const backendId = trip?.backendId;
  const tripIdKey = trip?.id;
  useEffect(() => {
    const bid = backendId;
    if (!bid || !isConfigured() || !tripIdKey) return;
    let alive = true;
    const poll = async () => {
      if (!alive) return;
      if (['CANCELLED', 'EXPIRED', 'COMPLETED'].includes(tripRef.current?.negotiation.state ?? '')) return;
      setSyncing(true);
      try {
        const cur = tripRef.current;
        const { ride, offers, driver } = await api.getRide(bid, cur?.qrToken);
        if (!alive) return;
        // Another driver won this ride — step aside gracefully (no chaos).
        if (ride.driverId && myDriverIdRef.current && ride.driverId !== myDriverIdRef.current
          && ['AGREED', 'IN_PROGRESS'].includes(String(ride.status || '').toUpperCase())) {
          setNotice('This ride was just taken by another driver. You are back to scanning — open rides appear in Requests.');
          pushNotification('Ride taken', 'Another driver accepted this ride first.', 'ride', bid);
          setTimeout(() => { setTrip(null); setInvite(null); connectedRef.current = false; }, 1200);
          return;
        }
        const list = (offers || []) as Array<{ id?: string; role?: string; rate?: number | string }>;
        const latest = list[list.length - 1];
        if (latest?.id && latest.id !== lastOfferIdRef.current) {
          const firstSeen = lastOfferIdRef.current !== null;
          lastOfferIdRef.current = String(latest.id);
          const actor = String(latest.role || '') === 'driver' ? 'driver' : 'passenger';
          if (firstSeen && actor === 'passenger') {
            const rate = Number(latest.rate || 0);
            const st = String(ride.status || '').toUpperCase();
            const text = st === 'AGREED' ? `Passenger approved ₹${money(rate)}/km` : st === 'REJECTED' ? 'Passenger rejected the ride' : `Passenger countered ₹${money(rate)}/km`;
            postAction('passenger', 'Passenger', text);
            pushNotification(st === 'AGREED' ? 'Fare agreed' : 'Passenger responded', text, 'ride', bid);
          }
        } else if (latest?.id) {
          lastOfferIdRef.current = String(latest.id);
        }
        setTrip((c) => (c ? mergeBackendRide(c, ride, offers as never[], driver, config) : c));
        const msgs = await api.listMessages(bid).catch(() => []);
        if (alive && msgs.length) setChat((listNow) => mergeBackendMessages(listNow, msgs));
        const st = String(ride.status || '').toUpperCase();
        if (alive && (st === 'IN_PROGRESS' || st === 'COMPLETED')) {
          const locs = await api.getLocations(bid).catch(() => []);
          if (alive && locs.length) setTrip((c) => (c ? { ...c, pings: mergePings(c.pings, locs) } : c));
        }
      } catch { /* PeerJS/local flow continues */ }
      finally { if (alive) setSyncing(false); }
    };
    void poll();
    const t = setInterval(() => void poll(), 4000);
    return () => { alive = false; clearInterval(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [backendId, tripIdKey, syncTick]);

  // Cancelled/expired rides bounce straight back to scan/profile.
  useEffect(() => {
    if (!trip || !invite || !['CANCELLED', 'EXPIRED'].includes(trip.negotiation.state)) return;
    const t = setTimeout(() => {
      setTrip(null);
      setInvite(null);
      setChat([]);
      connectedRef.current = false;
    }, 1400);
    return () => clearTimeout(t);
  }, [trip?.negotiation.state, trip?.id, invite]);

  // End the backend ride once when the trip completes locally.
  useEffect(() => {
    const t = tripRef.current;
    if (!t?.backendId || !isConfigured()) return;
    if (t.negotiation.state === 'COMPLETED' && endLoggedRef.current !== t.backendId) {
      endLoggedRef.current = t.backendId;
      setEnding(true);
      void api.endTrip(t.backendId, t.distanceKm).catch(() => {}).finally(() => setEnding(false));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trip?.backendId, trip?.negotiation.state, trip?.distanceKm]);

  async function startWithOtp() {
    const cur = tripRef.current;
    if (!cur || otpInput.length < 4) return;
    setStarting(true);
    setOtpError(null);
    const bid = cur.backendId;
    if (bid && isConfigured() && getToken()) {
      try {
        await api.startTrip(bid, otpInput);
        buzz();
        setTrip((c) => (c ? applyEvent(c, { type: 'START_TRIP' }, config) : c));
        peer.send({ type: 'start', tripId: cur.id, ts: Date.now() });
        postAction('driver', driverName, `${driverName} (Driver) started the trip`);
        return;
      } catch (e) {
        const msg = e instanceof Error ? e.message : 'Could not start trip';
        if (/wrong otp|expired/i.test(msg)) {
          setOtpError(msg);
          return;
        }
        // Not signed in as the driver / backend unreachable: fall back to the peer OTP check.
      } finally { setStarting(false); }
    }
    setStarting(false);
    peer.send({ type: 'startRequest', tripId: cur.id, otp: otpInput });
    setNotice('OTP sent to the passenger. The trip starts when they confirm it.');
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
            <span className="row small" style={{ alignItems: 'center' }}>
              <RefreshButton onRefresh={() => setSyncTick((n) => n + 1)} refreshing={syncing} label="Refresh ride status" />
              <span className={`chip chip-live${(peer.ready || trip.backendId) ? ' ok' : ''}`}><i></i> {trip.backendId ? 'Backend synced' : peer.ready ? 'Live' : 'Local mode'}</span>
            </span>
          </div>
          <p className="hint">{trip.pickup.label} → {trip.drop.label}</p>
          <p className="hint">{trip.distanceKm.toFixed(2)} km · suggested ₹{money(trip.suggestedRate)}/km</p>
          <MapView controls center={trip.pickup} markers={driverMarkers} route={trip.routeGeometry} height={220} />
          {trip.routeAlternatives && trip.routeAlternatives.length > 1 && !agreed && (
            <>
              <label className="field-label">Route options — tap the green line option to switch</label>
              <div className="saved-chips" role="group" aria-label="Route options">
                {trip.routeAlternatives.map((o, i) => (
                  <button
                    key={i}
                    type="button"
                    className={`saved-chip ${Math.abs(o.distanceKm - trip.distanceKm) < 0.05 ? 'on' : ''}`}
                    style={Math.abs(o.distanceKm - trip.distanceKm) < 0.05 ? { background: 'var(--primary)', color: '#fff' } : undefined}
                    onClick={() => {
                      setTrip((c) => (c ? { ...c, distanceKm: o.distanceKm, routeGeometry: o.geometry ?? c.routeGeometry, routeDurationSec: o.durationSec ?? c.routeDurationSec } : c));
                      peer.send({ type: 'route', tripId: trip.id, distanceKm: o.distanceKm, geometry: o.geometry, durationSec: o.durationSec });
                      postAction('driver', driverName, `${driverName} (Driver) adjusted the route to ${o.distanceKm.toFixed(1)} km`);
                    }}
                  >
                    {i === 0 ? 'Shortest' : o.label ? `Via ${o.label}` : `Option ${i + 1}`} · {o.distanceKm.toFixed(1)} km
                  </button>
                ))}
              </div>
            </>
          )}
          {!peer.ready && !trip.backendId && <p className="hint">Local mode — offers still travel over the shared link.</p>}
        </div>

        {!agreed && state !== 'CANCELLED' && state !== 'EXPIRED' && (
          <>
          <NegotiationPanel
            negotiation={trip.negotiation}
            actor="driver"
            onEvent={onNegotiationEvent}
            rateFloor={config.rateFloor}
            rateCeiling={config.rateCeiling}
            suggestedRate={trip.suggestedRate}
          />
          {!agreed && (
            <div className="card">
              <h3>Can't take this ride?</h3>
              <p className="hint">Pass it to a nearby driver friend — they can scan/open the same link and negotiate. The passenger's ride stays live either way.</p>
              <button type="button" className="btn" onClick={() => shareOrCopy({ title: 'MetrePi ride referral', text: `Can you take this ride? Pickup ${trip.pickup.label} → Drop ${trip.drop.label} (${trip.distanceKm.toFixed(1)} km). Open to negotiate:`, url: buildCompactInviteLink(trip, invite?.peerId) })}>
                Refer this ride to a driver friend
              </button>
            </div>
          )}
          </>
        )}

        {state === 'AGREED' && (
          <div className="card">
            <h3>Agreed ₹{money(trip.agreedRate ?? trip.negotiation.agreedRate ?? trip.suggestedRate)}/km</h3>
            <MapView controls
              center={trip.pickup}
              markers={[
                { ...trip.pickup, kind: 'pickup' as const, label: `Pickup: ${trip.pickup.label}` },
                { ...trip.drop, kind: 'drop' as const, label: `Drop: ${trip.drop.label}` },
                ...toPresenceMarkers(presenceEntries, { meId: getUser()?.id, center: trip.pickup, radiusKm: 15 }),
              ]}
              route={trip.routeGeometry}
              height={220}
            />
            <p className="hint">Green pin = your passenger at pickup. Head there, then enter the OTP to start.</p>
            <p className="hint">Ask the passenger for the 6-digit start OTP.</p>
            <label className="field-label">Passenger OTP</label>
            <input value={otpInput} onChange={(e) => setOtpInput(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" maxLength={6} placeholder="OTP shown on passenger screen" />
            {otpError && <p className="hint error">{otpError}</p>}
            <div className="row">
              <BusyButton className="primary" busy={starting} busyLabel="Starting trip…" disabled={otpInput.length < 4} onClick={() => void startWithOtp()}>Start trip</BusyButton>
              <BusyButton className="danger" busy={ending} busyLabel="Cancelling…" onClick={() => { setEnding(true); onNegotiationEvent({ type: 'CANCEL' }); }}>Cancel</BusyButton>
            </div>
          </div>
        )}

        {(state === 'IN_PROGRESS' || state === 'COMPLETED') && (
          <TripPanel
            trip={trip}
            role="driver"
            config={config}
            onUpdate={setTrip}
            send={peer.send}
            ending={ending}
            onPing={(p) => {
              const bid = tripRef.current?.backendId;
              if (!bid || !isConfigured()) return;
              const nowMs = Date.now();
              if (nowMs - lastPingSaveRef.current < 5000) return;
              lastPingSaveRef.current = nowMs;
              void api.saveLocation({ rideId: bid, lat: p.lat, lng: p.lng, ts: p.ts, qrToken: tripRef.current?.qrToken }).catch(() => {});
            }}
            onSos={() => {
              const bid = tripRef.current?.backendId;
              if (bid && isConfigured()) void api.logEvent('sos', { rideId: bid, phone: getUser()?.phone || '' }).catch(() => {});
              pushNotification('SOS sent', 'Alert sent to the passenger with your trip link.', 'sos', trip.backendId || trip.id);
            }}
          />
        )}

        {(state === 'CANCELLED' || state === 'EXPIRED') && (
          <div className="row">
            <button type="button" className="btn primary" onClick={() => { setTrip(null); setInvite(null); connectedRef.current = false; }}>Back</button>
            <BusyButton className="danger" busy={ending} busyLabel="Deleting ride…" onClick={async () => {
              const cur = tripRef.current;
              setEnding(true);
              try {
                if (cur?.backendId && isConfigured()) await api.deleteRide(cur.backendId, cur.qrToken).catch(() => {});
                pushNotification('Ride deleted', 'This ride was removed.', 'rides');
              } finally {
                setEnding(false);
                setTrip(null); setInvite(null); connectedRef.current = false;
              }
            }}>Delete this ride</BusyButton>
          </div>
        )}

        {!['CANCELLED', 'EXPIRED'].includes(state ?? '') && (
          <ChatPanel myRole="driver" messages={chat} disabled={!peer.ready && !trip.backendId} onSend={(text) => {
            const msg = makeMessage('driver', driverName, text);
            setChat((list) => appendMessage(list, msg));
            peer.send({ type: 'chat', tripId: trip.id, role: 'driver', name: msg.name, text: msg.text, ts: msg.ts, id: msg.id });
            if (trip.backendId && isConfigured()) void api.sendMessage({ rideId: trip.backendId, text: msg.text, by: 'driver', name: msg.name, id: msg.id }).catch(() => {});
          }} />
        )}
      </div>
    );
  }

  // ------------------------------ scan ------------------------------
  const passengerPresence = presenceEntries.filter((e) => e.role === 'passenger');
  return (
    <div className="screen">
      {profileCard}

      <div className="card">
        <h3>Passengers nearby right now</h3>
        <p className="hint">Green pins are passengers with the app open. Scan a QR — or check Requests — to grab a ride and negotiate.</p>
        <MapView controls
          center={passengerPresence[0] ?? presenceMe ?? { lat: 17.3299, lng: 78.467 }}
          markers={toPresenceMarkers(passengerPresence, { meId: getUser()?.id })}
          height={220}
        />
      </div>

      <div className="card">
        <h3>Scan passenger QR</h3>
        {scanning ? (
          <QrScanner onResult={onScan} />
        ) : (
          <button type="button" className="btn primary" onClick={() => setScanning(true)}><CameraIcon size={16} /> Scan QR</button>
        )}
        {scanning && <button type="button" className="btn ghost" onClick={() => setScanning(false)}>Stop camera</button>}

        <label className="field-label">…or paste the ride link</label>
        <div className="field-row single">
          <input value={paste} onChange={(e) => setPaste(e.target.value)} placeholder="https://…/#trip=… or raw QR" />
          <button type="button" className="btn" onClick={() => onScan(paste)}>Join</button>
        </div>
        {scanError && <p className="hint error">{scanError}</p>}
      </div>

      <p className="disclaimer">
        <AlertIcon size={14} /> Confirm local meter/fare rules. MetrePi is a fare-agreement &amp; distance-estimation tool, not a fare-setting service. You keep 100% of fare; payment is direct. Not legal advice.
      </p>
    </div>
  );
}