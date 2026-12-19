import { useCallback, useEffect, useRef, useState } from 'react';
import { MapView } from '../components/MapView';
import type { LatLng } from '../lib/types';
import { BusIcon, CarIcon, MapIcon, ScanIcon, SparkIcon, UserIcon } from '../components/Icons';
import type { Trip } from '../lib/types';
import { money } from '../lib/fare';
import { DEFAULT_CENTER, LOGO_SRC } from '../lib/constants';
import { usePresence } from '../hooks/usePresence';
import { toPresenceMarkers } from '../lib/presence';
import { getUser } from '../lib/api';
import { tgBuses } from '../lib/tgSrc';
import type { TGLiveBus } from '../lib/tgSrc';
import { busPinHtml, busTileHtml, livePinHtml, distLabel, distanceM } from '../lib/busMap';
import { loadCrowd, crowdRouteOf, occupancyOf, occupancyBreakdown, occupancyLast, busTypeOf, BUS_TYPE_META, OCCUPANCY_META, applyBusField, shareVote } from '../lib/crowd';
import { suggestRoutes } from '../lib/routeCatalog';
import { addReminder } from '../lib/reminders';
import { toast } from '../lib/toast';
import { NearbyDrivers } from '../components/NearbyDrivers';
import { RateEditor } from '../components/RateEditor';
import { BusyButton, ClearInput, RefreshButton } from '../components/ui';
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

  // ---- buses near me ----
  const [buses, setBuses] = useState<TGLiveBus[]>([]);
  const [busErr, setBusErr] = useState('');
  const [followRoutes, setFollowRoutes] = useState<string[]>(() => {
    try { return JSON.parse(localStorage.getItem('mp.followRoutes') || '[]') as string[]; } catch { return []; }
  });
  const [routeDraft, setRouteDraft] = useState('');
  const [activeRoute, setActiveRoute] = useState<string | null>(null);
  const [showBuses, setShowBuses] = useState(true);
  const [aiDraft, setAiDraft] = useState('');
  const [crowd, setCrowd] = useState(() => loadCrowd());
  const [busTick, setBusTick] = useState(0);

  useEffect(() => {
    try { localStorage.setItem('mp.followRoutes', JSON.stringify(followRoutes)); } catch { /* ignore */ }
  }, [followRoutes]);

  useEffect(() => {
    let alive = true;
    let timer: number | undefined;
    const load = async () => {
      const at = me ?? DEFAULT_CENTER;
      try {
        const base = await tgBuses({ lat: at.lat, lon: at.lng, radius_m: 10000, limit: 120 });
        let merged = base;
        if (followRoutes.length) {
          const per = await Promise.all(followRoutes.map((r) =>
            tgBuses({ route: r, lat: at.lat, lon: at.lng, radius_m: 60000, limit: 40 }).catch(() => [] as TGLiveBus[])));
          const byReg = new Map(base.map((b) => [b.reg, b]));
          per.flat().forEach((b) => byReg.set(b.reg, b));
          merged = Array.from(byReg.values());
        }
        if (alive) { setBuses(merged); setBusErr(''); }
      } catch (e) {
        if (alive) setBusErr(e instanceof Error ? e.message : 'Live buses unavailable');
      }
    };
    void load();
    timer = window.setInterval(() => void load(), 15000);
    return () => { alive = false; if (timer) window.clearInterval(timer); };
  }, [me, followRoutes, busTick]);

  const busesWithDist = buses.map((b) => ({
    ...b,
    distance: b.distance ?? (me ? distanceM({ lat: me.lat, lon: me.lng }, { lat: b.lat, lon: b.lon }) : undefined),
  }));
  const nearestBuses = [...busesWithDist].sort((a, b) => (a.distance ?? 1e9) - (b.distance ?? 1e9)).slice(0, 8);
  const marqueeText = nearestBuses.length
    ? nearestBuses.map((b) => `${b.route ? 'Route ' + b.route : 'Bus'} is ${distLabel(b.distance) || 'live'} away from you`).join('   ·   ')
    : '';

  function followRoute() {
    const r = routeDraft.trim().toUpperCase();
    if (!r) return;
    if (followRoutes.includes(r)) { setActiveRoute(r); toast.info(`Route ${r} already followed`); return; }
    setFollowRoutes((x) => [...x, r]);
    setActiveRoute(r);
    setRouteDraft('');
    toast.success(`Following route ${r}`, 'Its buses near you are shown on the map.');
  }

  function askMiniAI() {
    const q = aiDraft.trim();
    if (!q) return;
    try { sessionStorage.setItem('mp.aiDraft', q); } catch { /* ignore */ }
    onNavigate('ai');
  }

  function handleBusField(reg: string, field: string, value: string) {
    const b = buses.find((x) => x.reg === reg);
    const pos = b ? { lat: b.lat, lon: b.lon } : undefined;
    const role = getUser()?.role === 'driver' ? 'driver' : 'passenger';
    if (field === 'follow') {
      if (!b) return;
      if (!b.route) { toast.info('Route unknown', 'Add its bus number from the tile first.'); return; }
      setFollowRoutes((x) => (x.includes(b.route!) ? x : [...x, b.route!]));
      setActiveRoute(b.route);
      toast.success(`Following ${b.route}`, 'Its buses near you are shown on the map.');
      return;
    }
    if (field === 'remind') {
      if (!b) return;
      const at = me ? { lat: me.lat, lon: me.lng } : { lat: b.lat, lon: b.lon };
      addReminder({ reg: b.reg, route: b.route || undefined, lat: at.lat, lon: at.lon, radiusM: Number(value) || 1000, note: `${b.route || 'Bus ' + b.reg} within ${Number(value) || 1000} m` });
      toast.success('Reminder set', 'You will be notified when the bus is near.');
      return;
    }
    const res = applyBusField(reg, field, value, { pos, role });
    setCrowd(res.crowd);
    if (!res.ok) { toast.error('Not saved', res.message); return; }
    void shareVote(reg, pos).then((ok) =>
      ok ? toast.success('Shared with everyone', res.message) : toast.info('Saved on this device', res.message));
  }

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
            ...(me ? [{ id: 'home-me', lat: me.lat, lng: me.lng, kind: 'pickup' as const, label: 'You are here', html: livePinHtml(), size: [30, 30] as [number, number], anchor: [15, 15] as [number, number] }] : []),
            ...toPresenceMarkers(presenceEntries, { meId: getUser()?.id, driverActionLabel: 'Request this driver' }),
            ...(showBuses ? busesWithDist
              .filter((b) => !activeRoute || b.route === activeRoute)
              .slice(0, 15)
              .map((b) => ({
                id: 'home-bus-' + b.reg,
                lat: b.lat,
                lng: b.lon,
                kind: 'driver' as const,
                label: b.reg,
                html: busPinHtml({ ...b, route: b.route || crowdRouteOf(b.reg, crowd), occupancy: occupancyOf(b.reg, crowd, { lat: b.lat, lon: b.lon }) }),
                popupHtml: busTileHtml({ ...b, route: b.route || crowdRouteOf(b.reg, crowd) }, (() => {
                  const occ = occupancyOf(b.reg, crowd, { lat: b.lat, lon: b.lon });
                  const bd = occupancyBreakdown(b.reg, crowd, { lat: b.lat, lon: b.lon });
                  const last = occupancyLast(b.reg, crowd);
                  const tp = busTypeOf(b.reg, crowd);
                  return {
                    fromYouM: b.distance,
                    typeLabel: tp ? BUS_TYPE_META[tp].label : undefined,
                    type: tp,
                    occ,
                    suggestions: suggestRoutes(b.route || crowdRouteOf(b.reg, crowd) || ''),
                    occLabel: occ === 'none' ? 'No recent report' : OCCUPANCY_META[occ].label,
                    occColor: OCCUPANCY_META[occ].color,
                    lastUpdate: last.at ? new Date(last.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : undefined,
                    votes: last.votes,
                    confidence: bd.total >= 2 ? bd.confidence : undefined,
                  };
                })()),
                size: [60, 54] as [number, number],
                anchor: [30, 48] as [number, number],
                markerClass: 'bus-marker',
              })) : []),
          ]}
          height={260}
          theme="warm"
          onRefresh={() => { locate(); setBusTick((x) => x + 1); }}
          onMarkerAction={(driverId) => {
            const d = presenceEntries.find((e) => e.driverId === driverId);
            if (d) requestDriver(d);
          }}
          onBusField={(reg, field, value) => handleBusField(reg, field, value)}
        />
        <p className="hint">Blue pins = drivers live now — tap one to request them directly for your ride.</p>
        <p className="hint" style={{ marginTop: 8 }}>{meErr || (me ? 'Your live location is shown on the map.' : 'Allow location to centre the map on you.')}</p>
        <button type="button" className="btn primary" onClick={() => onNavigate('ride')}>Request a ride here</button>
      </section>

      <section className="card">
        <div className="trip-head">
          <h3><BusIcon size={16} /> Buses near you</h3>
          <button type="button" className={`chip${showBuses ? ' on' : ''}`} aria-pressed={showBuses} onClick={() => setShowBuses((v) => !v)}>
            {showBuses ? 'On map' : 'Show on map'}
          </button>
        </div>

        {marqueeText ? (
          <div className="marquee" aria-label="Live bus feed">
            <div className="marquee-track">
              <span>{marqueeText}</span>
              <span aria-hidden="true">{marqueeText}</span>
            </div>
          </div>
        ) : (
          <p className="hint">{busErr || 'Looking for buses around you…'}</p>
        )}

        <div className="chip-row" style={{ marginTop: 8 }}>
          <button type="button" className={`chip${activeRoute ? '' : ' on'}`} aria-pressed={!activeRoute} onClick={() => setActiveRoute(null)}>All buses</button>
          {followRoutes.map((r) => (
            <button key={r} type="button" className={`chip${activeRoute === r ? ' on' : ''}`} aria-pressed={activeRoute === r}
              onClick={() => setActiveRoute(activeRoute === r ? null : r)}>
              Route {r} <span className="chip-count">{buses.filter((b) => b.route === r).length}</span>
            </button>
          ))}
        </div>

        <div className="field-row single" style={{ marginTop: 6 }}>
          <ClearInput value={routeDraft} onChange={setRouteDraft} onKeyDown={(e) => { if (e.key === 'Enter') followRoute(); }} placeholder="Follow a route no. (e.g. 8A)" aria-label="Follow route" />
          <button type="button" className="btn ghost small" onClick={followRoute} disabled={!routeDraft.trim()}>Follow</button>
        </div>

        <p className="hint" style={{ fontSize: 12 }}>Route numbers appear for followed routes; other buses show only their live position.</p>

        <form className="mini-ai" onSubmit={(e) => { e.preventDefault(); askMiniAI(); }}>
          <SparkIcon size={15} />
          <input
            value={aiDraft}
            onChange={(e) => setAiDraft(e.target.value)}
            placeholder="I want to go to Gachibowli immediately — find the nearest bus"
            aria-label="Ask the AI about your trip"
          />
          <button type="submit" className="btn primary small" disabled={!aiDraft.trim()}>Ask AI</button>
        </form>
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
