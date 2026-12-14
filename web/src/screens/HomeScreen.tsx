import { useCallback, useEffect, useRef, useState } from 'react';
import { MapView } from '../components/MapView';
import type { LatLng } from '../lib/types';
import { CarIcon, MapIcon, ScanIcon, UserIcon } from '../components/Icons';
import type { Trip } from '../lib/types';
import { money } from '../lib/fare';
import { DEFAULT_CENTER, LOGO_SRC } from '../lib/constants';
import { usePresence } from '../hooks/usePresence';
import { toPresenceMarkers } from '../lib/presence';
import { getUser } from '../lib/api';
import { NearbyDrivers } from '../components/NearbyDrivers';
import { RateEditor } from '../components/RateEditor';
import { BusyButton, RefreshButton } from '../components/ui';
import { storage } from '../lib/storage';
import { XIcon } from '../components/Icons';
import type { Tab } from '../components/BottomNav';

function timeGreeting(): string {
  const h = new Date().getHours();
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  if (h < 21) return 'Good evening';
  return 'Good night';
}

interface Props {
  name?: string;
  history: Trip[];
  onNavigate: (t: Tab) => void;
  onRateSaved?: (rate: number) => Promise<string>;
}

export function HomeScreen({ name, history: historyProp, onNavigate, onRateSaved }: Props) {
  const [history, setHistory] = useState<Trip[]>(historyProp);
  const [clearing, setClearing] = useState(false);
  const [expandedTrip, setExpandedTrip] = useState<string | null>(null);
  function removeTrip(id: string) {
    const next = history.filter((t) => t.id !== id);
    setHistory(next);
    storage.setHistory(next);
  }
  function requestDriver(d: { driverId?: string; name: string; vehicleNo?: string }) {
    try { sessionStorage.setItem('mp.targetDriver', JSON.stringify({ driverId: d.driverId, name: d.name, vehicleNo: d.vehicleNo || '' })); } catch { /* ignore */ }
    onNavigate('ride');
  }
  function clearHistory() {
    setClearing(true);
    setTimeout(() => { setHistory([]); storage.setHistory([]); setClearing(false); }, 450);
  }
  const { entries: presenceEntries } = usePresence();
  const [mapFocus, setMapFocus] = useState<LatLng | null>(null);
  const [me, setMe] = useState<LatLng | null>(null);
  const [meErr, setMeErr] = useState<string | null>(null);
  const [locating, setLocating] = useState(false);

  const locate = useCallback(() => {
    if (!navigator.geolocation) { setMeErr('Location is not available on this device'); return; }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (p) => { setMe({ lat: p.coords.latitude, lng: p.coords.longitude }); setMeErr(null); setLocating(false); },
      () => { setMeErr('Enable location for nearby drivers'); setLocating(false); },
      { timeout: 8000 },
    );
  }, []);

  useEffect(() => { locate(); }, [locate]);

  const actions: Array<{ tab: Tab; title: string; sub: string; Icon: typeof MapIcon }> = [
    { tab: 'ride', title: 'Request a ride', sub: 'Set drop and rate', Icon: MapIcon },
    { tab: 'scan', title: 'Scan QR', sub: 'Join or view', Icon: ScanIcon },
    { tab: 'requests', title: 'My requests', sub: 'Synced rides', Icon: CarIcon },
    { tab: 'account', title: 'Account', sub: 'Profile and KYC', Icon: UserIcon },
  ];

  const blob1Ref = useRef<HTMLDivElement | null>(null);
  const blob2Ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    let raf = 0;
    const onScroll = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const y = window.scrollY || 0;
        if (blob1Ref.current) blob1Ref.current.style.transform = `translateY(${y * 0.18}px)`;
        if (blob2Ref.current) blob2Ref.current.style.transform = `translateY(${y * -0.1}px)`;
      });
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => { window.removeEventListener('scroll', onScroll); cancelAnimationFrame(raf); };
  }, []);

  return (
    <div className="screen home">
      <section className="hero-home">
        <div className="hero-blob b1" ref={blob1Ref} aria-hidden="true" />
        <div className="hero-blob b2" ref={blob2Ref} aria-hidden="true" />
        <img className="hero-logo-img" src={LOGO_SRC} alt="MetrePi" />
        <h1>{name ? `${timeGreeting()}, ${name.split(' ')[0]}` : 'Your ride, your rate'}</h1>
        <p>Agree a fair per-km fare with a nearby auto driver. No commission. Cash or UPI direct.</p>
        {presenceEntries.filter((e) => e.role === 'driver').length > 0 && (
          <span className="hero-online"><i /> {presenceEntries.filter((e) => e.role === 'driver').length} driver{presenceEntries.filter((e) => e.role === 'driver').length === 1 ? '' : 's'} live now</span>
        )}
        <div className="row">
          <button type="button" className="btn primary" onClick={() => onNavigate('ride')}>Request a ride</button>
          <button type="button" className="btn" onClick={() => onNavigate('scan')}>Scan QR</button>
        </div>
      </section>

      <div className="quick-grid">
        {actions.map(({ tab, title, sub, Icon }, i) => (
          <button key={title + i} type="button" className="quick-card" onClick={() => onNavigate(tab)}>
            <span className="q-ico"><Icon size={20} /></span>
            <span className="q-title">{title}</span>
            <span className="q-sub">{sub}</span>
          </button>
        ))}
      </div>

      <section className="card">
        <div className="trip-head">
          <h3>Your price per km</h3>
        </div>
        <RateEditor onSave={onRateSaved} label="Default price per km" />
      </section>

      <section className="card">
        <div className="trip-head">
          <h3>Near you</h3>
          <RefreshButton onRefresh={locate} refreshing={locating} label="Refresh my location" />
        </div>
        <MapView controls
          center={mapFocus ?? me ?? DEFAULT_CENTER}
          markers={[
            ...(me ? [{ ...me, kind: 'pickup' as const, label: 'You are here' }] : []),
            ...toPresenceMarkers(presenceEntries, { meId: getUser()?.id, driverActionLabel: 'Request this driver' }),
          ]}
          height={260}
          onMarkerAction={(driverId) => {
            const d = presenceEntries.find((e) => e.driverId === driverId);
            if (d) requestDriver(d);
          }}
        />
        <p className="hint">Blue pins = drivers live now — tap one to request them directly for your ride.</p>
        <p className="hint" style={{ marginTop: 8 }}>{meErr || (me ? 'Your live location is shown on the map.' : 'Allow location to centre the map on you.')}</p>
        <button type="button" className="btn primary" onClick={() => onNavigate('ride')}>Request a ride here</button>
      </section>

      <NearbyDrivers
        drivers={presenceEntries.filter((e) => e.role === 'driver' && e.userId !== getUser()?.id)}
        from={me}
        onPin={(d) => setMapFocus({ lat: d.lat, lng: d.lng })}
        onRequest={requestDriver}
      />

      <section className="card">
        <div className="trip-head">
          <h3>Recent trips</h3>
          {history.length > 0 && (
            <BusyButton className="ghost small" busy={clearing} busyLabel="Clearing…" onClick={clearHistory}>Clear all</BusyButton>
          )}
        </div>
        {history.length === 0 ? (
          <p className="hint">No trips yet. Complete a ride to see it here.</p>
        ) : (
          <ul className="trip-list">
            {history.slice(0, 6).map((t) => (
              <li key={t.id}>
                <span>{t.pickup.label} → {t.drop.label}</span>
                <span className="hint">{t.distanceKm.toFixed(1)} km · ₹{money(t.agreedRate ?? t.suggestedRate)}/km</span>
                {t.finalFare && <strong>₹{money(t.finalFare.total)}</strong>}
                <span className="row small">
                  <button type="button" className="btn ghost small" onClick={() => setExpandedTrip((id) => (id === t.id ? null : t.id))} aria-expanded={expandedTrip === t.id}>{expandedTrip === t.id ? 'Hide details' : 'View details'}</button>
                  <button type="button" className="btn ghost small" onClick={() => removeTrip(t.id)} aria-label="Remove trip from history"><XIcon size={13} /> Remove</button>
                </span>
                {expandedTrip === t.id && (
                  <div className="ride-detail">
                    <div className="fare-rows">
                      <div><span>Status</span><b>{t.negotiation.state}</b></div>
                      <div><span>Route</span><b>{t.distanceKm.toFixed(2)} km{t.routeDurationSec ? ` · ~${Math.round(t.routeDurationSec / 60)} min` : ''}</b></div>
                      <div><span>Agreed rate</span><b>₹{money(t.agreedRate ?? t.suggestedRate)}/km</b></div>
                      {t.driver && <div><span>Driver</span><b>{t.driver.name}{t.driver.vehicleNo ? ` · ${t.driver.vehicleNo}` : ''}{t.driver.vehicleModel ? ` · ${t.driver.vehicleModel}` : ''}</b></div>}
                      {t.driver?.licenceNo && <div><span>Licence</span><b>{t.driver.licenceNo}</b></div>}
                      {t.driverRating ? <div><span>Your rating</span><b>{'★'.repeat(t.driverRating)}{'☆'.repeat(5 - t.driverRating)}</b></div> : null}
                      <div><span>Booked</span><b>{new Date(t.createdAt).toLocaleString()}</b></div>
                      {t.startedAt ? <div><span>Started</span><b>{new Date(t.startedAt).toLocaleTimeString()}</b></div> : null}
                      {t.endedAt ? <div><span>Ended</span><b>{new Date(t.endedAt).toLocaleTimeString()}</b></div> : null}
                    </div>
                    {t.finalFare && (
                      <p className="hint" style={{ margin: 0 }}>
                        Fare: base ₹{money(t.finalFare.baseFare)} + {t.finalFare.distanceKm.toFixed(2)} km × ₹{money(t.finalFare.agreedRate)}
                        {t.finalFare.nightSurcharge ? ` + night ₹${money(t.finalFare.nightSurcharge)}` : ''} = <strong>₹{money(t.finalFare.total)}</strong>
                      </p>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
        <p className="hint">Synced rides can also be deleted permanently from the Requests tab.</p>
      </section>
    </div>
  );
}
