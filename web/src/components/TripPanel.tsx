import { useEffect, useRef, useState } from 'react';
import { MapView } from './MapView';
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
import { api, getUser } from '../lib/api';
import { pushNotification } from '../lib/notifications';
import { LOGO_SRC } from '../lib/constants';

declare global {
  interface Window {
    html2pdf?: (el: HTMLElement, opt?: Record<string, unknown>) => { save: (name?: string) => Promise<void> };
  }
}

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
  const [pdfBusy, setPdfBusy] = useState(false);
  const receiptRef = useRef<HTMLDivElement | null>(null);

  function applyRouteOption(o: { distanceKm: number; geometry?: number[][]; durationSec?: number }) {
    const cur = tripRef.current;
    onUpdate({ ...cur, distanceKm: o.distanceKm, routeGeometry: o.geometry ?? cur.routeGeometry, routeDurationSec: o.durationSec ?? cur.routeDurationSec });
    send({ type: 'route', tripId: cur.id, distanceKm: o.distanceKm, geometry: o.geometry, durationSec: o.durationSec });
  }

  // HTML receipt → PDF via html2pdf (one file only, single-flight).
  // The receipt subtree uses plain inline styles (no CSS vars/color-mix/
  // animations) so html2canvas renders it faithfully instead of blank pages.
  async function downloadReceiptPdf() {
    const el = receiptRef.current;
    if (!el || pdfBusy) return;
    setPdfBusy(true);
    const filename = `metrepi-receipt-${trip.id}.pdf`;
    try {
      const worker = (window as unknown as { html2pdf?: () => { set: (o: Record<string, unknown>) => { from: (e: HTMLElement) => { save: (n?: string) => Promise<unknown> } } } }).html2pdf;
      if (worker) {
        await worker().set({
          margin: 10,
          filename,
          image: { type: 'jpeg', quality: 0.96 },
          html2canvas: { scale: 2, useCORS: true, backgroundColor: '#ffffff', logging: false },
          jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' },
        }).from(el).save(filename);
        return;
      }
      throw new Error('PDF library unavailable');
    } catch {
      // Fallback: download the same receipt as a standalone HTML file.
      const html = `<!doctype html><html><head><meta charset="utf-8"><title>MetrePi receipt ${trip.id}</title></head><body>${el.innerHTML}</body></html>`;
      const url = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = `metrepi-receipt-${trip.id}.html`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
    } finally { setPdfBusy(false); }
  }

  const [receiptEmail, setReceiptEmail] = useState(getUser()?.email || '');
  const [emailBusy, setEmailBusy] = useState(false);
  const [emailNote, setEmailNote] = useState('');
  async function emailReceipt() {
    const to = receiptEmail.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) { setEmailNote('Enter a valid email for the receipt.'); return; }
    if (!trip.finalFare) return;
    setEmailBusy(true);
    setEmailNote('');
    try {
      await api.emailReceipt({
        email: to,
        rideId: trip.backendId || trip.id,
        qrToken: trip.qrToken,
        tripId: trip.id,
        driverName: trip.driver?.name || '',
        vehicleNo: trip.driver?.vehicleNo || '',
        licenceNo: trip.driver?.licenceNo || '',
        photoUrl: trip.driver?.photoUrl || '',
        from: trip.pickup.label,
        to: trip.drop.label,
        km: trip.finalFare.distanceKm,
        rate: trip.finalFare.agreedRate,
        baseFare: trip.finalFare.baseFare,
        distanceFare: trip.finalFare.distanceFare,
        nightSurcharge: trip.finalFare.nightSurcharge,
        total: trip.finalFare.total,
        endedAt: trip.endedAt || Date.now(),
        rating: trip.driverRating || 0,
      });
      setEmailNote(`Receipt sent to ${to}.`);
      pushNotification('Receipt emailed', `HTML receipt sent to ${to}.`, 'receipt', trip.backendId || trip.id);
    } catch (e) {
      setEmailNote(e instanceof Error ? e.message : 'Could not email receipt');
    } finally { setEmailBusy(false); }
  }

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
    ...(driverPos ? [{
      lat: driverPos.lat,
      lng: driverPos.lng,
      kind: 'driver' as const,
      label: `Driver (live)${trip.driver?.vehicleNo ? ` · ${trip.driver.vehicleNo}` : ''}`,
      html: `<span class="presence-pin driver">${String(trip.driver?.vehicleType || '').toLowerCase().includes('auto') || String(trip.driver?.vehicleType || '').toLowerCase().includes('shared') ? '🛺' : '🚙'}</span>`,
    }] : []),
  ];

  const link = shareUrl ?? buildCompactInviteLink(trip);
  // Tracking shares open view-only (no chat/cancel/negotiation for viewers).
  const viewLink = link.includes('view=1') ? link : `${link}&view=1`;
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

      <MapView controls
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
            <div className="lf-amt pop" key={Math.round(liveFare.total)}>₹{money(liveFare.total)}</div>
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

      {inProgress && trip.routeAlternatives && trip.routeAlternatives.length > 1 && (
        <>
          <label className="field-label">Route options — tap the green line to switch (shorter saves money)</label>
          <div className="saved-chips" role="group" aria-label="Route options during trip">
            {trip.routeAlternatives.map((o, i) => (
              <button
                key={i}
                type="button"
                className={`saved-chip ${Math.abs(o.distanceKm - trip.distanceKm) < 0.05 ? 'on' : ''}`}
                style={Math.abs(o.distanceKm - trip.distanceKm) < 0.05 ? { background: 'var(--primary)', color: '#fff' } : undefined}
                onClick={() => applyRouteOption(o)}
              >
                {i === 0 ? 'Shortest' : o.label ? `Via ${o.label}` : `Option ${i + 1}`} · {o.distanceKm.toFixed(1)} km
              </button>
            ))}
          </div>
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
            <button type="button" className="btn" onClick={() => shareOrCopy({ title: 'MetrePi trip', text: 'Track my MetrePi trip live (view only):', url: viewLink })}>
              Share trip link (view only)
            </button>
            {driverPos && (
              <a className="btn" href={`https://www.google.com/maps/search/?api=1&query=${driverPos.lat},${driverPos.lng}`} target="_blank" rel="noreferrer">
                Open driver in Maps
              </a>
            )}
          </div>
        </>
      )}

      {completed && trip.finalFare && (
        <>
          {/* Plain inline styles only inside the receipt: reliable for PDF conversion. */}
          <div
            ref={receiptRef}
            style={{ border: '1px solid #d0d7de', borderRadius: 14, padding: 16, background: '#ffffff', color: '#1f2328', fontFamily: 'Arial, Helvetica, sans-serif', display: 'grid', gap: 10, opacity: 1, transform: 'none' }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <img src={LOGO_SRC} alt="MetrePi" style={{ width: 44, height: 44, borderRadius: '50%', objectFit: 'cover' }} />
              <div>
                <div style={{ fontWeight: 800, fontSize: 17, color: '#0b6b3a' }}>MetrePi receipt</div>
                <div style={{ fontSize: 12, color: '#636c76' }}>One commitment for your ride · zero commission</div>
              </div>
            </div>
            {trip.driver && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, borderTop: '1px solid #d0d7de', paddingTop: 10 }}>
                {trip.driver.photoUrl ? (
                  <img src={`https://drive.google.com/thumbnail?id=${(trip.driver.photoUrl.match(/[-\w]{25,}/) || [''])[0]}&sz=w300`} alt={trip.driver.name} crossOrigin="anonymous" style={{ width: 52, height: 52, borderRadius: '50%', objectFit: 'cover' }} />
                ) : (
                  <div style={{ width: 52, height: 52, borderRadius: '50%', background: '#0b6b3a', color: '#ffffff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 800 }}>{(trip.driver.name || 'D').slice(0, 2).toUpperCase()}</div>
                )}
                <div>
                  <div style={{ fontWeight: 800 }}>{trip.driver.name}</div>
                  <div style={{ fontSize: 12, color: '#636c76' }}>{trip.driver.vehicleNo}{trip.driver.vehicleModel ? ` · ${trip.driver.vehicleModel}` : ''}{trip.driver.licenceNo ? ` · ${trip.driver.licenceNo}` : ''}</div>
                </div>
              </div>
            )}
            <div style={{ fontSize: 13, borderTop: '1px solid #d0d7de', paddingTop: 8 }}>
              <div><b>Route:</b> {trip.pickup.label} → {trip.drop.label}</div>
              <div><b>Distance:</b> {trip.finalFare.distanceKm.toFixed(2)} km</div>
              {trip.endedAt ? <div><b>Ended:</b> {new Date(trip.endedAt).toLocaleString()}</div> : null}
              {trip.driverRating ? <div><b>Passenger rating:</b> {'★'.repeat(trip.driverRating)}{'☆'.repeat(5 - trip.driverRating)}</div> : null}
            </div>
            <div style={{ fontSize: 13, borderTop: '1px solid #d0d7de', paddingTop: 8 }}>
              <div>Base fare — ₹{money(trip.finalFare.baseFare)}</div>
              <div>{trip.finalFare.distanceKm.toFixed(2)} km × ₹{money(trip.finalFare.agreedRate)}/km — ₹{money(trip.finalFare.distanceFare)}</div>
              {trip.finalFare.nightSurcharge ? <div>Night surcharge — ₹{money(trip.finalFare.nightSurcharge)}</div> : null}
              <div style={{ fontWeight: 900, fontSize: 16, color: '#0b6b3a', marginTop: 4 }}>Total paid to driver: ₹{money(trip.finalFare.total)}</div>
            </div>
            <div style={{ fontSize: 11, color: '#636c76' }}>Trip {trip.id} · Paid directly to the driver (cash/UPI) · MetrePi never holds money.</div>
          </div>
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
            <BusyButton busy={pdfBusy} busyLabel="Preparing PDF…" onClick={() => void downloadReceiptPdf()}>Download PDF receipt</BusyButton>
          </div>
          <div className="field-row single">
            <input type="email" value={receiptEmail} onChange={(e) => { setReceiptEmail(e.target.value); setEmailNote(''); }} placeholder="Email for HTML receipt" aria-label="Email for receipt" />
            <BusyButton busy={emailBusy} busyLabel="Sending receipt…" onClick={() => void emailReceipt()}>Email receipt</BusyButton>
          </div>
          {emailNote && <p className="hint" role="status">{emailNote}</p>}
        </>
      )}

      <SosButton tripShareUrl={link} tripId={trip.id} emergencyContact={trip.emergencyContact} onSos={() => { send({ type: 'sos', tripId: trip.id, ts: Date.now(), lat: driverPos?.lat, lng: driverPos?.lng }); onSos?.(); }} />
    </div>
  );
}
