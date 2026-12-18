import { useEffect, useMemo, useRef, useState } from 'react';
import { LocationField } from '../components/LocationField';
import { MapView } from '../components/MapView';
import { QrPanel } from '../components/QrPanel';
import { NegotiationPanel } from '../components/NegotiationPanel';
import { TripPanel } from '../components/TripPanel';
import { ChatPanel } from '../components/ChatPanel';
import { Stepper } from '../components/Stepper';
import { appendMessage, makeMessage, type ChatMessage } from '../lib/chat';
import { DEFAULT_CENTER, DEFAULT_FARE_CONFIG, QR_TTL_MS } from '../lib/constants';
import { calculateFare, clampRate, money, suggestedRateBand } from '../lib/fare';
import { buildCompactInviteLink } from '../lib/sharelink';
import { getRoute, type RouteResult } from '../lib/osrm';
import { shareOrCopy } from '../lib/share';
import { currentLocation, reverseGeocode } from '../lib/geocode';
import { haversineKm } from '../lib/geo';
import { applyEvent, createTrip, openingOffer } from '../lib/trip';
import { storage } from '../lib/storage';
import { randomId } from '../lib/ids';
import { api, getUser, isConfigured } from '../lib/api';
import { mergeBackendMessages, mergeBackendRide, mergePings } from '../lib/backendSync';
import { pushNotification } from '../lib/notifications';
import { BusyButton, RefreshButton } from '../components/ui';
import { usePresence } from '../hooks/usePresence';
import { nearbyDrivers, toPresenceMarkers } from '../lib/presence';
import { RadarOverlay } from '../components/RadarOverlay';
import { ClockIcon, SwapIcon } from '../components/Icons';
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

  // Prefill From/To when arriving from a Bus-to-Auto handoff in Transit.
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem('mp.handoffPrefill');
      if (!raw) return;
      sessionStorage.removeItem('mp.handoffPrefill');
      const h = JSON.parse(raw) as { pickup?: Place; drop?: Place };
      if (h.pickup && Number.isFinite(h.pickup.lat) && Number.isFinite(h.pickup.lng)) setPickup(h.pickup);
      if (h.drop && Number.isFinite(h.drop.lat) && Number.isFinite(h.drop.lng)) setDrop(h.drop);
    } catch { /* ignore */ }
  }, []);
  // Resume only a genuinely live, recent ride after a reload — never dump the
  // user back into stale From/To details from an old session.
  const [trip, setTrip] = useState<Trip | null>(() => {
    const saved = storage.getTrip();
    if (!saved || ['COMPLETED', 'CANCELLED', 'EXPIRED'].includes(saved.negotiation.state)) return null;
    const fresh = Date.now() - saved.createdAt < 2 * 60 * 60 * 1000;
    const qrAlive = saved.expiresAt > Date.now();
    return fresh && (qrAlive || saved.negotiation.state === 'IN_PROGRESS') ? saved : null;
  });
  const tripRef = useRef<Trip | null>(null);
  tripRef.current = trip;
  const [notice, setNotice] = useState<string | null>(null);
  const [vehiclePref, setVehiclePref] = useState<'any' | 'Auto' | 'Shared' | 'Cab'>('any');
  const [pickupNote, setPickupNote] = useState('');
  const [chat, setChat] = useState<ChatMessage[]>(() => (trip ? storage.getChat(trip.id) : []));
  const [startOtp, setStartOtp] = useState<string | null>(null);
  const startOtpRef = useRef<string | null>(null);
  startOtpRef.current = startOtp;
  const [tick, setTick] = useState(Date.now());
  const [creating, setCreating] = useState(false);
  const [createProgress, setCreateProgress] = useState(0);
  const [ending, setEnding] = useState(false);
  const [syncTick, setSyncTick] = useState(0);
  const [syncing, setSyncing] = useState(false);
  const endLoggedRef = useRef<string | null>(null);
  const ratingLoggedRef = useRef<string>('');
  const lastOfferIdRef = useRef<string | null>(null);

  const passengerName = getUser()?.name || storage.getPassengerName() || 'Passenger';
  const { entries: presenceEntries } = usePresence();
  const [radarKm, setRadarKm] = useState(5);
  const [targetDriverName, setTargetDriverName] = useState<string>(() => {
    try { return (JSON.parse(sessionStorage.getItem('mp.targetDriver') || 'null') as { name?: string } | null)?.name || ''; } catch { return ''; }
  });
  const [autoSearching, setAutoSearching] = useState(false);
  const [routeIdx, setRouteIdx] = useState(0);

  // The "Requested <driver>…" banner must not linger once the ride is agreed/live.
  useEffect(() => {
    if (['AGREED', 'IN_PROGRESS', 'COMPLETED'].includes(trip?.negotiation.state ?? '')) setNotice(null);
  }, [trip?.negotiation.state]);
  const buzz = () => { try { navigator.vibrate?.(60); } catch { /* unsupported */ } };

  const [bandMin, bandMax] = suggestedRateBand(config);

  const peer = useTripPeer('passenger', trip?.id ?? null, !!trip);

  useEffect(() => {
    const t = setInterval(() => setTick(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    if (!trip) setRate(String(bandMax));
  }, [bandMax, trip]);

  // start OTP: shown to the passenger, entered by the driver.
  // With a backend ride the OTP comes from getStartOtp; locally we mint a 6-digit code.
  useEffect(() => {
    if (trip?.negotiation.state === 'AGREED' && !startOtp && !trip.backendId) setStartOtp(String(Math.floor(100000 + Math.random() * 900000)));
  }, [trip?.negotiation.state, startOtp, trip?.backendId]);

  useEffect(() => storage.setEmergencyContact(emergencyContact), [emergencyContact]);
  // Persist live rides for resume-after-reload; never resurrect cancelled/expired ones.
  useEffect(() => {
    if (!trip) return;
    if (['CANCELLED', 'EXPIRED'].includes(trip.negotiation.state)) storage.setTrip(null);
    else storage.setTrip(trip);
  }, [trip]);

  // Chat survives closing/reopening the browser mid-ride.
  useEffect(() => {
    if (trip) storage.setChat(trip.id, chat);
  }, [trip?.id, chat]);

  // Cancelled/expired rides go straight back to the book-a-ride form.
  useEffect(() => {
    if (!trip || !['CANCELLED', 'EXPIRED'].includes(trip.negotiation.state)) return;
    const t = setTimeout(() => {
      resetRide();
      setNotice('That ride ended — the form below is ready for a fresh booking.');
    }, 1400);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trip?.negotiation.state, trip?.id]);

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
        case 'counter': {
          setTrip(applyEvent(cur, { type: 'COUNTER', actor: 'driver', perKmRate: msg.perKmRate }, config));
          postAction('driver', cur.driver?.name || 'Driver', `${cur.driver?.name || 'Driver'} countered ₹${money(msg.perKmRate)}/km`);
          pushNotification('Driver countered', `${cur.driver?.name || 'Driver'} offered ₹${money(msg.perKmRate)}/km.`, 'ride', cur.backendId || cur.id);
          break;
        }
        case 'accept': {
          const agreedRate = cur.negotiation.currentOffer?.perKmRate ?? msg.perKmRate;
          const next = applyEvent(cur, { type: 'ACCEPT', actor: 'driver' }, config);
          setTrip({ ...next, agreedRate: next.negotiation.agreedRate ?? agreedRate });
          buzz();
          postAction('driver', cur.driver?.name || 'Driver', `${cur.driver?.name || 'Driver'} approved ₹${money(agreedRate)}/km`);
          pushNotification('Fare agreed', `${cur.driver?.name || 'Driver'} approved ₹${money(agreedRate)}/km. Share the start OTP to begin.`, 'ride', cur.backendId || cur.id);
          break;
        }
        case 'cancel': {
          // A driver declining before agreement does NOT cancel your ride —
          // it stays open for the next driver. Only post-agreement cancels end it.
          const preAgreement = !['AGREED', 'IN_PROGRESS', 'COMPLETED'].includes(cur.negotiation.state);
          if (preAgreement) {
            const who = cur.driver?.name || 'Driver';
            setTrip((c) => (c ? { ...c, driver: undefined, negotiation: { ...c.negotiation, state: 'QR_GENERATED', currentOffer: undefined, agreedRate: undefined } } : c));
            postAction('driver', who, `${who} declined — your ride is still open for other drivers`);
            setNotice(`${who} declined this ride. Your request stays live — another driver can still accept.`);
            pushNotification('Driver declined', 'Your ride is still open — waiting for the next driver.', 'ride', cur.backendId || cur.id);
          } else {
            setTrip(applyEvent(cur, { type: 'CANCEL' }, config));
            postAction('driver', cur.driver?.name || 'Driver', `${cur.driver?.name || 'Driver'} cancelled the ride`);
          }
          break;
        }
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
        case 'route': {
          setTrip((c) => (c ? { ...c, distanceKm: msg.distanceKm, routeGeometry: msg.geometry ?? c.routeGeometry, routeDurationSec: msg.durationSec ?? c.routeDurationSec } : c));
          postAction('driver', cur.driver?.name || 'Driver', `Driver adjusted the route to ${msg.distanceKm.toFixed(1)} km`);
          break;
        }
        case 'chat': {
          const incomingId = msg.id || `${msg.ts}_${msg.role}`;
          setChat((list) => (list.some((m) => m.id === incomingId) ? list : appendMessage(list, { id: incomingId, role: msg.role, name: msg.name, text: msg.text, ts: msg.ts })));
          break;
        }
        default: break;
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trip?.id, peer.ready, peer, config]);

  useEffect(() => {
    if (trip && peer.peerId && trip.peerId !== peer.peerId) setTrip((cur) => (cur ? { ...cur, peerId: peer.peerId ?? undefined } : cur));
  }, [peer.peerId, trip]);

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

  // Backend sync: poll the Sheets ride/offers/messages/GPS while a synced trip is live.
  const backendId = trip?.backendId;
  const tripIdKey = trip?.id;
  useEffect(() => {
    const bid = backendId;
    if (!bid || !isConfigured() || !tripIdKey) return;
    let alive = true;
    const poll = async () => {
      if (!alive) return;
      // Stop syncing a finished ride — cancelled/expired/completed must stay finished.
      if (['CANCELLED', 'EXPIRED', 'COMPLETED'].includes(tripRef.current?.negotiation.state ?? '')) return;
      setSyncing(true);
      try {
        const cur = tripRef.current;
        const { ride, offers, driver } = await api.getRide(bid, cur?.qrToken);
        if (!alive) return;
        const list = (offers || []) as Array<Record<string, unknown> & { id?: string; role?: string; rate?: number | string }>;
        const latest = list[list.length - 1] as { id?: string; role?: string; rate?: number | string; status?: string } | undefined;
        if (latest?.id && latest.id !== lastOfferIdRef.current) {
          const firstSeen = lastOfferIdRef.current !== null;
          lastOfferIdRef.current = String(latest.id);
          const actor = String(latest.role || '') === 'driver' ? 'driver' : 'passenger';
          if (firstSeen && actor === 'driver' && String(latest.status || '') === 'DECLINED') {
            const who = cur?.driver?.name || 'Driver';
            postAction('driver', who, `${who} declined — your ride is still open for other drivers`);
            pushNotification('Driver declined', 'Your ride stays live — waiting for the next driver.', 'ride', bid);
          } else if (firstSeen && actor === 'driver') {
            const rate = Number(latest.rate || 0);
            const who = cur?.driver?.name || 'Driver';
            const st = String(ride.status || '').toUpperCase();
            const text = st === 'AGREED' ? `${who} approved ₹${money(rate)}/km` : st === 'REJECTED' ? `${who} rejected the ride` : `${who} countered ₹${money(rate)}/km`;
            postAction('driver', who, text);
            pushNotification(st === 'AGREED' ? 'Fare agreed' : 'Driver responded', text, 'ride', bid);
          }
        } else if (latest?.id) {
          lastOfferIdRef.current = String(latest.id);
        }
        setTrip((c) => (c ? mergeBackendRide(c, ride, offers as never[], driver, config) : c));
        const msgs = await api.listMessages(bid).catch(() => []);
        if (alive && msgs.length) setChat((listNow) => mergeBackendMessages(listNow, msgs));
        if (String(ride.status || '').toUpperCase() === 'AGREED' && cur?.qrToken) {
          const otp = await api.getStartOtp(bid, cur.qrToken).catch(() => null);
          if (alive && otp?.otp) setStartOtp(otp.otp);
        }
        const st = String(ride.status || '').toUpperCase();
        if (alive && (st === 'IN_PROGRESS' || st === 'COMPLETED')) {
          const locs = await api.getLocations(bid).catch(() => []);
          if (alive && locs.length) setTrip((c) => (c ? { ...c, pings: mergePings(c.pings, locs) } : c));
        }
      } catch { /* backend unreachable: PeerJS/local flow continues */ }
      finally { if (alive) setSyncing(false); }
    };
    void poll();
    const t = setInterval(() => void poll(), 4000);
    return () => { alive = false; clearInterval(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [backendId, tripIdKey, syncTick]);

  // End the backend ride once; rate the driver once (server + local notification).
  useEffect(() => {
    const t = tripRef.current;
    if (!t?.backendId || !isConfigured()) return;
    if (t.negotiation.state === 'COMPLETED' && endLoggedRef.current !== t.backendId) {
      endLoggedRef.current = t.backendId;
      setEnding(true);
      void api.endTrip(t.backendId, t.distanceKm).catch(() => {}).finally(() => setEnding(false));
    }
    const ratingKey = `${t.backendId}:${t.driverRating ?? 0}`;
    if (t.driverRating && ratingLoggedRef.current !== ratingKey) {
      ratingLoggedRef.current = ratingKey;
      void api.logEvent('driver_rated', { rideId: t.backendId, rating: t.driverRating, driverName: t.driver?.name || '', phone: getUser()?.phone || '' }).catch(() => {});
      pushNotification('Thanks for rating', `You rated ${t.driver?.name || 'your driver'} ${t.driverRating} star${t.driverRating === 1 ? '' : 's'}.`, 'ride', t.backendId || t.id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trip?.backendId, trip?.negotiation.state, trip?.driverRating]);

  async function calculateRoute() {
    if (!pickup || !drop) { setRouteError('Choose both pickup and drop locations.'); return; }
    setRouting(true); setRouteError(null);
    try { setRoute(await getRoute(pickup, drop)); setRouteIdx(0); }
    catch (e) { setRouteError(e instanceof Error ? e.message : 'Routing failed'); }
    finally { setRouting(false); }
  }

  const routeOptions = route
    ? [{ distanceKm: route.distanceKm, durationSec: route.durationSec, geometry: route.geometry }, ...(route.alternatives ?? [])]
    : [];
  const effRoute = routeOptions[routeIdx] ?? routeOptions[0] ?? null;

  async function autoSearchDrivers() {
    setAutoSearching(true);
    setNotice(null);
    let from = pickup;
    if (!from) {
      try {
        const loc = await currentLocation();
        const label = await reverseGeocode(loc.lat, loc.lng);
        from = { ...loc, label };
        setPickup(from);
      } catch {
        setNotice('Set your pickup first — or allow location — then Auto Search finds the nearest driver.');
        setAutoSearching(false);
        return;
      }
    }
    const near = nearbyDrivers(presenceEntries, from, 25, getUser()?.id)
      .map((d) => ({ d, km: haversineKm(from!, d) }))
      .sort((a, b) => a.km - b.km);
    const best = near[0];
    if (!best) {
      setNotice('No drivers are online within 25 km right now. Your radar stays on — drivers appear live as they open the app.');
    } else {
      try { sessionStorage.setItem('mp.targetDriver', JSON.stringify({ driverId: best.d.driverId, name: best.d.name, vehicleNo: best.d.vehicleNo || '' })); } catch { /* ignore */ }
      setTargetDriverName(best.d.name);
      setNotice(`Auto Search found ${best.d.name} · ${best.km.toFixed(1)} km away — set your drop, calculate the route, and send them the request.`);
    }
    setAutoSearching(false);
  }

  async function createRide() {
    if (!pickup || !drop || !effRoute) return;
    storage.addRecentPlace(drop);
    storage.addRecentPlace(pickup);
    const perKmOffer = clampRate(Number(rate) || bandMax, config);
    const t = createTrip({
      pickup,
      drop,
      distanceKm: effRoute.distanceKm,
      routeGeometry: effRoute.geometry,
      routeDurationSec: effRoute.durationSec,
      routeAlternatives: routeOptions.length > 1 ? routeOptions : undefined,
      perKmOffer,
      suggestedRate: perKmOffer,
      emergencyContact,
      config,
    });
    setTrip(t);
    setNotice(null);
    if (!isConfigured()) return;
    setCreating(true);
    setCreateProgress(35);
    try {
      const u = getUser();
      // Tapped a nearby driver on the radar/home map? This ride is for them.
      let targetDriverId = '';
      let targetDriverName = '';
      try {
        const td = JSON.parse(sessionStorage.getItem('mp.targetDriver') || 'null') as { driverId?: string; name?: string } | null;
        targetDriverId = td?.driverId || '';
        targetDriverName = td?.name || '';
        sessionStorage.removeItem('mp.targetDriver');
      } catch { /* no targeted driver */ }
      const r = await api.createRide({
        passengerName: u?.name || storage.getPassengerName() || 'Passenger',
        passengerPhone: u?.phone || '',
        driverId: targetDriverId || undefined,
        driverName: targetDriverName || undefined,
        from: pickup.label, to: drop.label,
        fromLat: pickup.lat, fromLng: pickup.lng, toLat: drop.lat, toLng: drop.lng,
        km: effRoute.distanceKm, etaMin: Math.max(1, Math.round((effRoute.durationSec || 0) / 60)),
        rate: perKmOffer, fare: +(effRoute.distanceKm * perKmOffer).toFixed(2), mode: `passenger:${vehiclePref}`,
      });
      setCreateProgress(100);
      if (r.id) {
        // Adopt the backend ride id + token so QR, chat, OTP and GPS all sync.
        setTrip((c) => (c && c.id === t.id ? { ...c, id: r.id, backendId: r.id, qrToken: r.qrToken || c.qrToken, expiresAt: r.expiresAt || c.expiresAt } : c));
        // Opening offer on the backend so drivers (even without PeerJS) can
        // see your price and accept/counter immediately — no negotiation deadlock.
        void api.sendOffer(r.id, perKmOffer, 'counter', r.qrToken).catch(() => {});
        if (pickupNote.trim()) {
          const noteMsg = makeMessage('passenger', passengerName, `Pickup note: ${pickupNote.trim()}`);
          setChat((list) => appendMessage(list, noteMsg));
          void api.sendMessage({ rideId: r.id, text: noteMsg.text, by: 'passenger', name: noteMsg.name, id: noteMsg.id }).catch(() => {});
        }
        if (targetDriverId) {
          void api.pingDriver({ driverId: targetDriverId, rideId: r.id, from: pickup.label, to: drop.label, km: effRoute.distanceKm, rate: perKmOffer }).catch(() => {});
        }
        pushNotification('Ride request created', targetDriverId ? `Requested ${targetDriverName || 'driver'} specifically — waiting for them to accept.` : 'Share the QR — drivers nearby can scan and negotiate.', 'ride');
        if (targetDriverId) setNotice(`Requested ${targetDriverName || 'the nearby driver'} — they can accept from Requests and negotiate here.`);
      }
    } catch (err) {
      setNotice(`Ride created on this device. Backend sync failed (${err instanceof Error ? err.message : 'unreachable'}); QR/link sharing still works.`);
    } finally {
      setCreating(false);
      setTimeout(() => setCreateProgress(0), 700);
    }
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
      void api.logEvent('negotiation_' + kind, { rideId: bid, rate: offerRate, by: 'passenger', name: passengerName }).catch(() => {});
    };
    if (e.type === 'COUNTER') {
      peer.send({ type: 'counter', perKmRate: e.perKmRate, round: next.negotiation.offers.length, tripId: cur.id });
      postAction('passenger', passengerName, `${passengerName} (Passenger) countered ₹${money(e.perKmRate)}/km`);
      backendOffer('counter', e.perKmRate);
    } else if (e.type === 'ACCEPT') {
      const agreed = next.agreedRate ?? next.negotiation.agreedRate ?? 0;
      buzz();
      peer.send({ type: 'accept', perKmRate: agreed, tripId: cur.id });
      postAction('passenger', passengerName, `${passengerName} (Passenger) approved ₹${money(agreed)}/km`);
      backendOffer('approve', agreed);
    } else if (e.type === 'CANCEL') {
      peer.send({ type: 'cancel', tripId: cur.id });
      postAction('passenger', passengerName, `${passengerName} (Passenger) cancelled the ride`);
      backendOffer('reject', cur.agreedRate ?? cur.suggestedRate);
    }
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
    const cur = tripRef.current;
    if (cur?.backendId) {
      // Backend token stays the same; just extend the local display window and re-share.
      setTrip((c) => (c ? { ...c, expiresAt: Date.now() + QR_TTL_MS } : c));
      setNotice('QR refreshed. Share the same secure link again.');
      return;
    }
    setTrip((c) => (c ? { ...c, createdAt: Date.now(), expiresAt: Date.now() + QR_TTL_MS, qrToken: randomId(12) } : c));
    setNotice('New QR generated.');
  }

  const [deletingRide, setDeletingRide] = useState(false);
  async function deleteCurrentRide() {
    const cur = tripRef.current;
    setDeletingRide(true);
    try {
      if (cur?.backendId && isConfigured()) await api.deleteRide(cur.backendId, cur.qrToken).catch(() => {});
      if (cur) storage.setHistory(storage.getHistory().filter((h) => h.id !== cur.id && h.id !== cur.backendId));
      pushNotification('Ride deleted', 'This ride was removed from your device' + (cur?.backendId ? ' and the backend.' : '.'), 'rides');
    } finally {
      setDeletingRide(false);
      resetRide();
    }
  }

  function resetRide() {
    storage.setTrip(null);
    if (tripRef.current) storage.clearChat(tripRef.current.id);
    setTrip(null);
    setChat([]);
    setStartOtp(null);
    setNotice(null);
    setRoute(null);
    endLoggedRef.current = null;
    ratingLoggedRef.current = '';
    lastOfferIdRef.current = null;
  }

  const state = trip?.negotiation.state;
  const agreed = state === 'AGREED' || state === 'IN_PROGRESS' || state === 'COMPLETED';
  const qrLeft = trip ? Math.max(0, Math.ceil((trip.expiresAt - tick) / 1000)) : 0;

  // Compact QR (~300 chars): no route geometry, short keys — always scannable.
  const qrValue = useMemo(() => (trip ? buildCompactInviteLink(trip, trip.peerId ?? peer.peerId ?? undefined) : ''), [trip, peer.peerId]);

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
            <span className="row small" style={{ alignItems: 'center' }}>
              <RefreshButton onRefresh={() => setSyncTick((n) => n + 1)} refreshing={syncing} label="Refresh ride status" />
              <span className={`conn ${(peer.ready || trip.backendId) ? 'ok' : ''}`}><i />{trip.backendId ? 'Backend synced' : peer.ready ? 'Realtime on' : 'Local mode'}</span>
            </span>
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
          {!peer.ready && !trip.backendId && <p className="hint">Local mode — share the link below; negotiation works over the shared link.</p>}
        </div>

        {!agreed && state !== 'CANCELLED' && state !== 'EXPIRED' && (
          <div className="card">
            <div className="trip-head">
              <h3>Radar · looking for a driver</h3>
              <span className="row small" style={{ margin: 0 }}>
                <button type="button" className={`chip ${radarKm === 5 ? 'on' : ''}`} onClick={() => setRadarKm(5)}>5 km</button>
                <button type="button" className={`chip ${radarKm === 15 ? 'on' : ''}`} onClick={() => setRadarKm(15)}>15 km</button>
              </span>
            </div>
            <div className="radar-wrap">
              <MapView controls
                center={trip.pickup}
                markers={[
                  { ...trip.pickup, kind: 'pickup' as const, label: `Pickup: ${trip.pickup.label}` },
                  { ...trip.drop, kind: 'drop' as const, label: `Drop: ${trip.drop.label}` },
                  ...toPresenceMarkers(presenceEntries, { meId: getUser()?.id, center: trip.pickup, radiusKm: radarKm, driverActionLabel: trip.backendId ? 'Request this driver' : undefined }),
                ]}
                route={trip.routeGeometry}
                height={240}
                onMarkerAction={(driverId) => {
                  const d = presenceEntries.find((e) => e.driverId === driverId);
                  if (!trip.backendId || !d?.driverId) return;
                  void api.pingDriver({ driverId: d.driverId, rideId: trip.backendId, from: trip.pickup.label, to: trip.drop.label, km: trip.distanceKm, rate: trip.agreedRate ?? trip.suggestedRate })
                    .then(() => { setNotice(`${d.name} requested specifically — they can accept from Requests.`); pushNotification('Driver requested', `${d.name} was pinged for this ride.`, 'ride', trip.backendId || trip.id); })
                    .catch(() => setNotice('Could not ping that driver. The QR/link still works for anyone.'));
                }}
              />
              <RadarOverlay
                label="Searching nearby drivers…"
                sub={`${nearbyDrivers(presenceEntries, trip.pickup, radarKm, getUser()?.id).length} driver(s) within ${radarKm} km · tap a blue pin to request them`}
              />
            </div>
            <p className="hint">Blue pins are drivers with the app open right now. Tap one to request them directly — they still see your QR, fare and route before accepting.</p>
          </div>
        )}

        {!agreed && state !== 'CANCELLED' && state !== 'EXPIRED' && (
          <div className="card">
            <div className="trip-head"><h3>Let a driver scan</h3><span className="pill warn">{qrLeft > 0 ? `${Math.floor(qrLeft / 60)}:${String(qrLeft % 60).padStart(2, '0')} left` : 'QR expired'}</span></div>
            {qrLeft > 0 ? <QrPanel value={qrValue} caption="Single-use QR · scan with any camera" size={220} /> : <p className="hint">Your QR expired for safety. Generate a new one to continue.</p>}
            <div className="row">
              <button type="button" className="btn" onClick={() => shareOrCopy({ title: 'MetrePi ride', text: 'Scan to join my MetrePi ride', url: qrValue })}>Share link</button>
              <BusyButton className="ghost" busy={syncing} busyLabel="Refreshing…" onClick={refreshQr}>Refresh QR</BusyButton>
            </div>
            <button type="button" className="btn ghost" onClick={simulateDriver}>Simulated driver (single device demo)</button>
          </div>
        )}

        {state !== 'CANCELLED' && state !== 'EXPIRED' && !agreed && (
          <NegotiationPanel negotiation={trip.negotiation} actor="passenger" onEvent={onNegotiationEvent} rateFloor={config.rateFloor} rateCeiling={config.rateCeiling} suggestedRate={trip.suggestedRate} />
        )}

        {state === 'AGREED' && (
          <div className="card">
            <h3>Fare agreed · ₹{money(trip.agreedRate ?? trip.negotiation.agreedRate ?? trip.suggestedRate)}/km</h3>
            {trip.driver && <p className="hint">Driver: {trip.driver.name} · {trip.driver.vehicleNo}</p>}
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
            <p className="hint">You can see each other live: blue pin = your driver heading to pickup.</p>
            <FareBreakdownView fare={est} />
            <div className="otp-card">
              <p className="hint">Share this OTP with the driver. The ride starts when they enter it.</p>
              <div className="start-otp">{startOtp ?? '----'}</div>
            </div>
            <BusyButton className="danger" busy={ending} busyLabel="Cancelling…" onClick={() => { setEnding(true); onNegotiationEvent({ type: 'CANCEL' }); }}>Cancel before start</BusyButton>
          </div>
        )}

        {(state === 'IN_PROGRESS' || state === 'COMPLETED') && (
          <TripPanel
            trip={trip}
            role="passenger"
            config={config}
            onUpdate={setTrip}
            send={peer.send}
            shareUrl={qrValue}
            ending={ending}
            onSos={() => {
              if (trip.backendId && isConfigured()) void api.logEvent('sos', { rideId: trip.backendId, phone: getUser()?.phone || '', lat: trip.pings[trip.pings.length - 1]?.lat ?? '', lng: trip.pings[trip.pings.length - 1]?.lng ?? '' }).catch(() => {});
              pushNotification('SOS sent', 'Your emergency contact and driver were alerted with your trip link.', 'sos', trip.backendId || trip.id);
            }}
          />
        )}

        {(state === 'CANCELLED' || state === 'EXPIRED') && (
          <div className="card">
            <h3>{state === 'CANCELLED' ? 'Ride cancelled' : 'Request expired'}</h3>
            <div className="row">
              <button type="button" className="btn primary" onClick={resetRide}>Start over</button>
              <BusyButton className="danger" busy={deletingRide} busyLabel="Deleting ride…" onClick={() => void deleteCurrentRide()}>Delete this ride</BusyButton>
            </div>
          </div>
        )}

        {!['CANCELLED', 'EXPIRED', 'COMPLETED'].includes(state ?? '') && (
          <ChatPanel myRole="passenger" messages={chat} disabled={!peer.ready && !trip.backendId} onSend={(text) => {
            const msg = makeMessage('passenger', passengerName, text);
            setChat((list) => appendMessage(list, msg));
            peer.send({ type: 'chat', tripId: trip.id, role: 'passenger', name: msg.name, text: msg.text, ts: msg.ts, id: msg.id });
            if (trip.backendId && isConfigured()) void api.sendMessage({ rideId: trip.backendId, text: msg.text, by: 'passenger', name: msg.name, id: msg.id }).catch(() => {});
          }} />
        )}

        {state === 'COMPLETED' && (
          <div className="row">
            <button type="button" className="btn primary" onClick={resetRide}>New ride</button>
            <BusyButton className="danger" busy={deletingRide} busyLabel="Deleting ride…" onClick={() => void deleteCurrentRide()}>Delete this ride</BusyButton>
          </div>
        )}
      </div>
    );
  }

  // ----------------------- setup (no ride yet) -----------------------
  const preview = effRoute ? calculateFare(effRoute.distanceKm, Number(rate) || bandMax, config) : null;
  return (
    <div className="screen">
      {notice && <div className="banner">{notice}</div>}
      <div className="card">
        <h2>Where to?</h2>
        <p className="hint">Agree a fair per-km rate with a nearby auto driver. No commission. Cash or UPI direct.</p>

        <LocationField label="From · Pickup" value={pickup} allowGps placeholder="Your location" onChange={(p) => setPickup(p)} />
        <div className="swap-row">
          <button
            type="button"
            className="icon-btn swap-btn"
            aria-label="Swap pickup and drop"
            title="Swap From/To"
            onClick={() => { const a = pickup; setPickup(drop); setDrop(a); }}
          >
            <SwapIcon size={17} />
          </button>
        </div>
        <LocationField label="To · Drop" value={drop} placeholder="Destination" onChange={(p) => setDrop(p)} />

        {storage.getRecentPlaces().length > 0 && (
          <div className="saved-chips" aria-label="Recent places">
            <span className="hint" style={{ margin: 0 }}><ClockIcon size={12} /> Recent:</span>
            {storage.getRecentPlaces().map((sp, i) => (
              <button
                key={`${sp.lat}-${sp.lng}-${i}`}
                type="button"
                className="saved-chip"
                onClick={() => {
                  const place = { lat: sp.lat, lng: sp.lng, label: sp.label };
                  if (activeTarget === 'pickup') setPickup(place); else setDrop(place);
                }}
              >
                {sp.label} → {activeTarget}
              </button>
            ))}
          </div>
        )}

        {storage.getSavedPlaces().length > 0 && (
          <div className="saved-chips" aria-label="Saved places">
            {storage.getSavedPlaces().map((sp) => (
              <button
                key={sp.id}
                type="button"
                className="saved-chip"
                onClick={() => {
                  const place = { lat: sp.lat, lng: sp.lng, label: sp.label };
                  if (activeTarget === 'pickup') setPickup(place); else setDrop(place);
                }}
              >
                {sp.label} → {activeTarget}
              </button>
            ))}
          </div>
        )}

        <MapView controls
          center={pickup ?? drop ?? DEFAULT_CENTER}
          markers={mapMarkers}
          route={effRoute?.geometry}
          height={380}
          zoom={17}
          onPick={async (p) => {
            const label = await reverseGeocode(p.lat, p.lng);
            if (activeTarget === 'pickup') setPickup({ ...p, label }); else setDrop({ ...p, label });
            setNotice(`${activeTarget === 'pickup' ? 'Pickup' : 'Drop'} set from map: ${label}`);
          }}
        />
        <div className="row small">
          <button type="button" className={`chip ${activeTarget === 'pickup' ? 'on' : ''}`} onClick={() => setActiveTarget('pickup')}>Tap map → From (pickup)</button>
          <button type="button" className={`chip ${activeTarget === 'drop' ? 'on' : ''}`} onClick={() => setActiveTarget('drop')}>Tap map → To (drop)</button>
        </div>
        {notice && <p className="hint" role="status">{notice}</p>}

        <label className="field-label">Vehicle preference</label>
        <div className="saved-chips" role="group" aria-label="Vehicle preference">
          {(['any', 'Auto', 'Shared', 'Cab'] as const).map((v) => (
            <button key={v} type="button" className={`saved-chip ${vehiclePref === v ? 'on' : ''}`} style={vehiclePref === v ? { background: 'var(--primary)', color: '#fff' } : undefined} onClick={() => setVehiclePref(v)}>
              {v === 'any' ? 'Any vehicle' : v}
            </button>
          ))}
        </div>

        <label className="field-label">Note for driver (optional)</label>
        <input value={pickupNote} maxLength={120} placeholder="e.g. Waiting at main gate, blue shirt…" onChange={(e) => setPickupNote(e.target.value)} />

        <details className="safety-fold">
          <summary>Safety options — emergency contact for SOS</summary>
          <label className="field-label">Emergency contact (for SOS + trip share)</label>
          <input type="tel" value={emergencyContact} placeholder="e.g. +91…" onChange={(e) => setEmergencyContact(e.target.value)} />
          <p className="hint">Used only by the SOS button during a live trip.</p>
        </details>

        {targetDriverName && (
          <div className="banner" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
            <span style={{ fontSize: 13 }}>Sending your request to <b>{targetDriverName}</b> — no QR needed for them.</span>
            <button type="button" className="btn small" style={{ background: '#fff', color: 'var(--primary)' }} onClick={() => { setTargetDriverName(''); try { sessionStorage.removeItem('mp.targetDriver'); } catch { /* ignore */ } }}>Change</button>
          </div>
        )}

        <div className="row">
          <BusyButton className="primary" busy={routing} busyLabel="Calculating route…" disabled={!pickup || !drop} progress={routing ? 65 : undefined} onClick={calculateRoute}>
            Calculate route
          </BusyButton>
          <BusyButton busy={autoSearching} busyLabel="Searching radar…" progress={autoSearching ? 55 : undefined} onClick={() => void autoSearchDrivers()}>
            Auto Search drivers
          </BusyButton>
        </div>
        {routing && <div className="progress-bar" aria-label="Calculating route"><i style={{ width: '65%' }} /></div>}
        {routeError && <p className="hint error">{routeError}</p>}
      </div>

      {route && preview && effRoute && (
        <div className="card">
          <h3>Fare estimate</h3>
          <p className="hint">
            {effRoute.distanceKm.toFixed(2)} km{effRoute.durationSec ? ` · ~${Math.round(effRoute.durationSec / 60)} min` : ''}
            {route.source === 'straight-line' && ' (straight-line estimate; routing unavailable)'}
          </p>
          {routeOptions.length > 1 && (
            <>
              <label className="field-label">Route options — tap a green route to switch (shorter can save money)</label>
              <div className="saved-chips" role="group" aria-label="Route options">
                {routeOptions.map((o, i) => (
                  <button
                    key={i}
                    type="button"
                    className={`saved-chip ${routeIdx === i ? 'on' : ''}`}
                    style={routeIdx === i ? { background: 'var(--primary)', color: '#fff' } : undefined}
                    onClick={() => setRouteIdx(i)}
                  >
                    {i === 0 ? 'Shortest' : o.label ? `Via ${o.label}` : `Option ${i + 1}`} · {o.distanceKm.toFixed(1)} km
                  </button>
                ))}
              </div>
            </>
          )}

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
          {(() => {
            const cur = Number(rate) || bandMax;
            const pct = Math.min(100, Math.max(0, ((cur - config.rateFloor) / Math.max(1, config.rateCeiling - config.rateFloor)) * 100));
            const caption = cur < bandMin ? 'Below the fair band — a driver may decline' : cur > bandMax ? 'Generous offer — pickup will likely be quick' : 'Inside the fair band — sweet spot';
            return (
              <>
                <div className="band-meter" aria-hidden="true"><i style={{ left: `${pct}%` }} /></div>
                <p className="band-caption">₹{money(config.rateFloor)} ·—— {caption} ——· ₹{money(config.rateCeiling)}</p>
              </>
            );
          })()}

          <FareBreakdownView fare={preview} />

          <BusyButton className="primary" busy={creating} progress={createProgress} busyLabel="Sending request…" onClick={createRide}>
            {targetDriverName ? `Send request to ${targetDriverName}` : 'Create ride + QR'}
          </BusyButton>
        </div>
      )}

      <p className="disclaimer">
        MetrePi is a fare-agreement &amp; distance-estimation tool, not a fare-setting service. Auto fares are regulated in many Indian states; check local rules. Not legal advice.
      </p>
    </div>
  );
}
