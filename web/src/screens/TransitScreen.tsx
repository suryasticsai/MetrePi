import { useEffect, useMemo, useState } from 'react';
import { MapView } from '../components/MapView';
import type { MapMarker, MapTheme } from '../components/MapView';
import { BusIcon, BusStopIcon, PinIcon, ClockIcon, TrainIcon, PlusIcon, XIcon, RouteIcon } from '../components/Icons';
import { BusyButton, ClearInput } from '../components/ui';
import { toast, haptic } from '../lib/toast';
import {
  tgStops, tgDepartures, tgPlan, tgBuses, findStop, suggestPlaces, resolvePlace,
  TGSRC_CENTER, formatMins,
} from '../lib/tgSrc';
import type { TGStop, TGDeparture, TGLiveBus, TGPlan } from '../lib/tgSrc';
import type { Tab } from '../components/BottomNav';

interface Props { onNavigate?: (t: Tab) => void }

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));

/** Top-view bus with a heading triangle at the front (rotated with the bearing). */
const TOP_BUS_SVG = `<svg width="20" height="34" viewBox="0 0 20 34" fill="none" aria-hidden="true">
  <path d="M10 0 L15.5 6.5 H4.5 Z" fill="currentColor"/>
  <rect x="2" y="6" width="16" height="27" rx="5" fill="currentColor"/>
  <rect x="4.5" y="9" width="11" height="4" rx="1.5" fill="#fff" fill-opacity=".85"/>
  <rect x="4.5" y="26" width="11" height="4" rx="1.5" fill="#fff" fill-opacity=".3"/>
  <path d="M5 15.5h10M5 18.5h10M5 21.5h10" stroke="#fff" stroke-opacity=".35" stroke-width="1"/>
  <path d="M6.5 31.5h7" stroke="#fff" stroke-opacity=".55" stroke-width="1.2" stroke-linecap="round"/>
</svg>`;

const LAST_SEEN_KEY = 'mp.busLastSeen.v1';

interface LastSeen { lat: number; lon: number; bearing?: number; route?: string; ts: number }

function loadLastSeen(): Record<string, LastSeen> {
  try { return JSON.parse(localStorage.getItem(LAST_SEEN_KEY) || '{}') as Record<string, LastSeen>; } catch { return {}; }
}
function saveLastSeen(o: Record<string, LastSeen>) {
  try { localStorage.setItem(LAST_SEEN_KEY, JSON.stringify(o)); } catch { /* storage full/blocked */ }
}

function gpsAge(fix?: number): string {
  if (fix == null) return 'live';
  if (fix < 60) return Math.round(fix) + ' sec old';
  return Math.round(fix / 60) + ' min old';
}

function distLabel(m?: number): string {
  if (m == null) return '';
  return m < 1000 ? Math.round(m) + ' m' : (m / 1000).toFixed(1) + ' km';
}

function clockPlus(hhmm: string, add: number): string {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm);
  if (!m) return hhmm;
  const t = (Number(m[1]) * 60 + Number(m[2]) + add) % 1440;
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

/** Stacked pin: route-number pill sitting on top of a top-view bus that points along its bearing. */
function busPinHtml(b: TGLiveBus, sleeping = false): string {
  const color = sleeping ? '#6b7280' : b.route ? '#0b6b3a' : '#475569';
  const stale = b.fix != null && b.fix > 600;
  const rot = b.bearing != null ? `transform:rotate(${Math.round(b.bearing)}deg);` : '';
  const pill = sleeping
    ? `<span class="bus-pin-no" style="border-color:${color};color:${color}">ZZ</span>`
    : b.route
      ? `<span class="bus-pin-no" style="border-color:${color};color:${color}">${esc(b.route)}</span>`
      : '';
  return `<div class="bus-pin${stale ? ' stale' : ''}${sleeping ? ' sleeping' : ''}">
    ${pill}
    <span class="bus-pin-veh" style="color:${color};${rot}">${TOP_BUS_SVG}</span>
  </div>`;
}

function busPopupHtml(b: TGLiveBus): string {
  const lat = b.lat.toFixed(5);
  const lon = b.lon.toFixed(5);
  return `<div class="bus-pop">
    <div class="bus-pop-head"><span class="bus-pop-no">${esc(b.route || 'TGS')}</span><b>${esc(b.route ? 'Route ' + b.route : 'City bus')}</b></div>
    <div class="bus-pop-row"><span>Vehicle</span><b>${esc(b.reg)}</b></div>
    <div class="bus-pop-row"><span>Speed</span><b>${b.speed != null ? Math.round(b.speed) + ' km/h' : 'stopped'}</b></div>
    <div class="bus-pop-row"><span>GPS</span><b>${gpsAge(b.fix)}</b></div>
    ${b.distance != null ? `<div class="bus-pop-row"><span>From map centre</span><b>${distLabel(b.distance)}</b></div>` : ''}
    <div class="bus-pop-row"><span>Position</span><b><button type="button" class="bus-pop-coord" data-copy="${lat},${lon}" title="Copy coordinates">${lat}, ${lon}</button></b></div>
    <a class="bus-pop-link" href="https://maps.reclaim.city/tgsrtc/b/${encodeURIComponent(b.reg)}" target="_blank" rel="noreferrer">Open on TGSRTC map</a>
  </div>`;
}

function sleepPopupHtml(reg: string, s: LastSeen): string {
  const lat = s.lat.toFixed(5);
  const lon = s.lon.toFixed(5);
  const when = new Date(s.ts).toLocaleString([], { hour: '2-digit', minute: '2-digit', day: '2-digit', month: 'short' });
  return `<div class="bus-pop">
    <div class="bus-pop-head"><span class="bus-pop-no" style="border-color:#6b7280;color:#6b7280">ZZ</span><b>Parked / offline</b></div>
    <div class="bus-pop-row"><span>Vehicle</span><b>${esc(reg)}</b></div>
    <div class="bus-pop-row"><span>Last seen</span><b>${esc(when)}</b></div>
    <div class="bus-pop-row"><span>Last position</span><b><button type="button" class="bus-pop-coord" data-copy="${lat},${lon}" title="Copy coordinates">${lat}, ${lon}</button></b></div>
    <a class="bus-pop-link" href="https://maps.reclaim.city/tgsrtc/?stop=${lat},${lon}" target="_blank" rel="noreferrer">Open on TGSRTC map</a>
  </div>`;
}

function stopPopupHtml(s: TGStop): string {
  const routes = s.routes.length ? s.routes.slice(0, 10).join(', ') + (s.routes.length > 10 ? ` +${s.routes.length - 10} more` : '') : 'No routes listed';
  return `<div class="bus-pop">
    <div class="bus-pop-head"><span class="bus-pop-no" style="border-color:#0b6b3a;color:#0b6b3a">S</span><b>${esc(s.name)}</b></div>
    <div class="bus-pop-row"><span>Routes</span><b>${esc(routes)}</b></div>
    <a class="bus-pop-link" href="https://maps.reclaim.city/tgsrtc/?stop=${encodeURIComponent(s.lat + ',' + s.lon)}" target="_blank" rel="noreferrer">Open stop on map</a>
  </div>`;
}

interface TripLeg { from: string; to: string; plan: TGPlan }
interface Trip { legs: TripLeg[]; totalMins: number }

/** TGSRTC transit + travel planner screen for Hyderabad and Telangana.
 *  Data from reclaim.city TGSRTC map (key-free, read-only). Credit: reclaim.city.
 */
export function TransitScreen({ onNavigate }: Props) {
  // journey planner
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [viaInput, setViaInput] = useState('');
  const [vias, setVias] = useState<string[]>([]);
  const [time, setTime] = useState('');
  const [trip, setTrip] = useState<Trip | null>(null);
  const [tripErr, setTripErr] = useState('');
  const [tripBusy, setTripBusy] = useState(false);
  const [locNote, setLocNote] = useState('');

  // stops
  const [stops, setStops] = useState<TGStop[]>([]);
  const [stopsErr, setStopsErr] = useState('');
  const [stopQuery, setStopQuery] = useState('');
  const [selectedStop, setSelectedStop] = useState<TGStop | null>(null);
  const [deps, setDeps] = useState<TGDeparture[]>([]);
  const [depErr, setDepErr] = useState('');

  // live buses
  const [buses, setBuses] = useState<TGLiveBus[]>([]);
  const [busesErr, setBusesErr] = useState('');
  const [updatedAt, setUpdatedAt] = useState<number | null>(null);
  const [radiusKm, setRadiusKm] = useState(25);
  const [trackedRoutes, setTrackedRoutes] = useState<string[]>([]);
  const [routeInput, setRouteInput] = useState('');
  const [listFilter, setListFilter] = useState('');
  const [lastSeen, setLastSeen] = useState<Record<string, LastSeen>>(() => loadLastSeen());

  // map
  const [theme, setTheme] = useState<MapTheme>(() => {
    const t = localStorage.getItem('mp.mapTheme');
    return t === 'light' || t === 'dark' ? t : 'streets';
  });
  const [showBuses, setShowBuses] = useState(true);
  const [showStops, setShowStops] = useState(true);
  const [showSleeping, setShowSleeping] = useState(true);
  const [focusId, setFocusId] = useState<string | undefined>(undefined);

  useEffect(() => {
    try { localStorage.setItem('mp.mapTheme', theme); } catch { /* ignore */ }
  }, [theme]);

  const planRoutes = useMemo(
    () => Array.from(new Set((trip?.legs || []).flatMap((l) => l.plan.legs).filter((l) => l.mode === 'bus' && l.route).map((l) => String(l.route)))),
    [trip],
  );
  const allTracked = useMemo(() => Array.from(new Set([...planRoutes, ...trackedRoutes])), [planRoutes, trackedRoutes]);

  // Live buses: poll every 15 s, tracking the plan's routes + chosen routes.
  useEffect(() => {
    let alive = true;
    let timer: number | undefined;
    const load = async () => {
      try {
        const base = await tgBuses({ lat: TGSRC_CENTER.lat, lon: TGSRC_CENTER.lng, radius_m: radiusKm * 1000, limit: 300 });
        let merged = base;
        if (allTracked.length) {
          const per = await Promise.all(
            allTracked.map((r) => tgBuses({ route: r, lat: TGSRC_CENTER.lat, lon: TGSRC_CENTER.lng, radius_m: 80_000, limit: 60 }).catch(() => [] as TGLiveBus[])),
          );
          const byReg = new Map(base.map((b) => [b.reg, b]));
          per.flat().forEach((b) => byReg.set(b.reg, b)); // route-labelled copies win
          merged = Array.from(byReg.values());
        }
        if (!alive) return;
        setBuses(merged);
        setBusesErr('');
        setUpdatedAt(Date.now());
        // remember positions for buses that later go offline
        setLastSeen((prev) => {
          const next = { ...prev };
          const now = Date.now();
          for (const b of merged) next[b.reg] = { lat: b.lat, lon: b.lon, bearing: b.bearing, route: b.route, ts: now };
          const cutoff = now - 12 * 3600_000;
          for (const k of Object.keys(next)) {
            const v = next[k];
            if (v && v.ts < cutoff) delete next[k];
          }
          const keys = Object.keys(next).sort((a, b) => (next[b]?.ts || 0) - (next[a]?.ts || 0));
          keys.slice(120).forEach((k) => delete next[k]);
          saveLastSeen(next);
          return next;
        });
      } catch (e) {
        if (alive) setBusesErr(e instanceof Error ? e.message : 'Live buses unavailable');
      }
    };
    void load();
    timer = window.setInterval(() => void load(), 15000);
    return () => { alive = false; if (timer) window.clearInterval(timer); };
  }, [allTracked, radiusKm]);

  // nearby stops (or a stop search)
  const loadStops = async (q?: string) => {
    try {
      const s = await tgStops(q || undefined, q ? undefined : TGSRC_CENTER.lat, q ? undefined : TGSRC_CENTER.lng, 30);
      setStops(s);
      setStopsErr('');
    } catch (e) {
      setStopsErr(e instanceof Error ? e.message : 'Stops unavailable');
    }
  };
  useEffect(() => { void loadStops(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);

  // departures for the selected stop
  useEffect(() => {
    if (!selectedStop) { setDeps([]); return; }
    let alive = true;
    (async () => {
      setDepErr('');
      try {
        const d = await tgDepartures(selectedStop.id, { window_min: 60, limit: 10 });
        if (alive) setDeps(d);
      } catch (e) {
        if (alive) setDepErr(e instanceof Error ? e.message : 'Departures unavailable');
      }
    })();
    return () => { alive = false; };
  }, [selectedStop]);

  async function useMyLocation(which: 'from' | 'to') {
    if (!navigator.geolocation) { setLocNote('Location is not available on this device.'); toast.error('Location unavailable', 'This device has no location service.'); return; }
    setLocNote('Finding your location…');
    navigator.geolocation.getCurrentPosition(async (p) => {
      const raw = `${p.coords.latitude.toFixed(4)},${p.coords.longitude.toFixed(4)}`;
      const name = await resolvePlace(raw).catch(() => raw);
      if (which === 'from') setFrom(name); else setTo(name);
      const note = name === raw ? `No TGSRTC stop near you — using ${raw}.` : `Using ${name} (nearest stop to you).`;
      setLocNote(note);
      (name === raw ? toast.info : toast.success)('Location set', note);
      haptic();
    }, () => { setLocNote('Could not get your location. Type a place instead.'); toast.error('Location failed', 'Type a place instead.'); }, { timeout: 8000, maximumAge: 60000 });
  }

  /** Resolve a place and refuse silently-wrong fuzzy matches (e.g. Warangal → Wargal). */
  async function resolveOrThrow(name: string): Promise<string> {
    const r = await findStop(name);
    if (!r) throw new Error(`“${name}” was not found in the TGSRTC stop list.`);
    const a = norm(r.name);
    const b = norm(name);
    if (!a.includes(b.slice(0, Math.min(4, b.length))) && !b.includes(a.slice(0, 4))) {
      const sug = await suggestPlaces(name).catch(() => []);
      throw new Error(`“${name}” isn’t in the TGSRTC feed. Did you mean ${sug.slice(0, 3).map((s) => '“' + s + '”').join(', ') || 'another stop'}?`);
    }
    return r.name;
  }

  async function planTrip() {
    const points = [from, ...vias, to].map((s) => s.trim()).filter(Boolean);
    if (points.length < 2) { setTripErr('Enter a start and a destination'); return; }
    setTripBusy(true); setTripErr(''); setTrip(null);
    try {
      const named: string[] = [];
      for (const p of points) named.push(await resolveOrThrow(p));
      let clock = time;
      const legs: TripLeg[] = [];
      for (let i = 0; i < named.length - 1; i++) {
        const a = named[i];
        const b = named[i + 1];
        if (!a || !b) continue;
        const p = await tgPlan(a, b, clock ? { time: clock } : undefined);
        if (!p.legs.length) throw new Error(`No TGSRTC bus route found from ${a} to ${b}. Try a nearby stop.`);
        legs.push({ from: a, to: b, plan: p });
        if (p.arrive) clock = clockPlus(p.arrive, 10);
      }
      const totalMins = legs.reduce((s, l) => s + l.plan.totalMins, 0) + Math.max(0, legs.length - 1) * 10;
      setTrip({ legs, totalMins });
      toast.success('Trip planned', `${legs.length} leg${legs.length === 1 ? '' : 's'} · ${formatMins(totalMins)} total`);
      haptic();
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Journey planner unavailable';
      setTripErr(msg);
      toast.error('Could not plan trip', msg);
    } finally { setTripBusy(false); }
  }

  function addVia() {
    const v = viaInput.trim();
    if (!v || vias.length >= 3) return;
    setVias((x) => [...x, v]);
    setViaInput('');
    toast.info(`Via ${v} added`, 'The trip will stop there between legs.');
  }

  function trackRoute() {
    const r = routeInput.trim().toUpperCase();
    if (!r) return;
    if (trackedRoutes.includes(r)) { toast.info(`Route ${r} already tracked`); return; }
    setTrackedRoutes((x) => [...x, r]);
    setRouteInput('');
    toast.success(`Tracking route ${r}`, 'Its buses now show the route number on the map.');
    haptic();
  }

  const now = Date.now();
  const sleeping = useMemo(() => {
    const active = new Set(buses.map((b) => b.reg));
    return Object.entries(lastSeen)
      .filter(([reg, s]) => !active.has(reg) && now - s.ts < 12 * 3600_000)
      .slice(0, 60);
  }, [lastSeen, buses, now]);

  const stopMarkers: MapMarker[] = showStops ? stops.map((s) => ({
    id: 'stop-' + s.id,
    lat: s.lat,
    lng: s.lon,
    kind: 'pickup' as const,
    label: s.name,
    html: '<div class="stop-pin">S</div>',
    popupHtml: stopPopupHtml(s),
    size: [26, 26],
    anchor: [13, 13],
  })) : [];

  const busMarkers: MapMarker[] = showBuses ? buses.map((b) => ({
    id: 'bus-' + b.reg,
    lat: b.lat,
    lng: b.lon,
    kind: 'driver' as const,
    label: b.reg,
    html: busPinHtml(b),
    popupHtml: busPopupHtml(b),
    size: [56, 52],
    anchor: [28, 46],
    markerClass: 'bus-marker',
  })) : [];

  const sleepMarkers: MapMarker[] = showSleeping ? sleeping.map(([reg, s]) => ({
    id: 'sleep-' + reg,
    lat: s.lat,
    lng: s.lon,
    kind: 'sleep' as const,
    label: reg,
    html: busPinHtml({ id: reg, reg, lat: s.lat, lon: s.lon, bearing: s.bearing, route: s.route }, true),
    popupHtml: sleepPopupHtml(reg, s),
    size: [56, 52],
    anchor: [28, 46],
    markerClass: 'bus-marker',
  })) : [];

  const allMarkers = [...stopMarkers, ...busMarkers, ...sleepMarkers];

  const filter = listFilter.trim().toLowerCase();
  const shownBuses = filter
    ? buses.filter((b) => b.reg.toLowerCase().includes(filter) || (b.route || '').toLowerCase().includes(filter))
    : buses;
  const shownStops = stops;

  const updatedLabel = updatedAt ? new Date(updatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '';

  return (
    <div className="screen">
      {/* ---------- journey planner ---------- */}
      <div className="card">
        <div className="trip-head">
          <h2><BusIcon size={18} /> TGSRTC Transit</h2>
          <span className="badge">Buses + Auto</span>
        </div>
        <p className="hint">Plan multi-leg bus trips, track live buses, find stops, or combine bus + auto for the last mile.</p>

        <div className="field-row single" style={{ marginBottom: 8 }}>
          <ClearInput value={from} onChange={setFrom} placeholder="From (e.g. Charminar)" aria-label="From" />
          <button type="button" className="btn icon small" aria-label="Use my location for From" onClick={() => void useMyLocation('from')}><PinIcon size={14} /></button>
        </div>
        <div className="field-row single" style={{ marginBottom: 8 }}>
          <ClearInput value={to} onChange={setTo} placeholder="To (e.g. Uppal, ECIL, Secunderabad)" aria-label="To" />
          <button type="button" className="btn icon small" aria-label="Use my location for To" onClick={() => void useMyLocation('to')}><PinIcon size={14} /></button>
        </div>

        {vias.map((v, i) => (
          <div key={`${v}-${i}`} className="via-chip">
            <RouteIcon size={13} /> via {v}
            <button type="button" aria-label={`Remove via ${v}`} onClick={() => setVias((x) => x.filter((_, j) => j !== i))}><XIcon size={12} /></button>
          </div>
        ))}
        {vias.length < 3 && (
          <div className="field-row single" style={{ marginBottom: 8 }}>
            <ClearInput value={viaInput} onChange={setViaInput} onKeyDown={(e) => { if (e.key === 'Enter') addVia(); }} placeholder="Via (optional) — e.g. Uppal" aria-label="Via place" />
            <button type="button" className="btn ghost small" onClick={addVia} disabled={!viaInput.trim()}><PlusIcon size={13} /> Add</button>
          </div>
        )}

        <div className="field-row single" style={{ marginBottom: 8 }}>
          <input type="time" value={time} onChange={(e) => setTime(e.target.value)} placeholder="Leave at" aria-label="Leave at" />
          <BusyButton className="primary" busy={tripBusy} busyLabel="Planning…" onClick={() => void planTrip()}>Plan trip</BusyButton>
          {time && <button type="button" className="btn ghost small" onClick={() => setTime('')}>Clear</button>}
        </div>
        {locNote && <p className="hint" style={{ fontSize: 12 }}>{locNote}</p>}
        {tripErr && <p className="hint error" role="alert">{tripErr}</p>}

        {trip && (
          <div className="trip-plan">
            <div className="trip-summary">
              <span><b>{formatMins(trip.totalMins)}</b> total</span>
              <span><b>{trip.legs.reduce((s, l) => s + l.plan.buses, 0)}</b> buses</span>
              <span><b>{trip.legs.length - 1}</b> transfers</span>
            </div>
            {trip.legs.map((leg, li) => (
              <div key={`${leg.from}-${leg.to}-${li}`} className="trip-leg">
                <div className="trip-leg-head">
                  <b>{leg.from} → {leg.to}</b>
                  <span>{formatMins(leg.plan.totalMins)}</span>
                </div>
                {leg.plan.legs.map((l, i) => (
                  <div key={i} className="trip-step">
                    <span className={`leg-tag ${l.mode}`}>{l.mode === 'walk' ? 'WALK' : 'BUS'}</span>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div className="trip-step-main">
                        {l.mode === 'bus' ? `Route ${l.route} · ${l.from} → ${l.to}` : `Walk ${formatMins(l.mins)}${l.to ? ' to ' + l.to : ''}`}
                      </div>
                      {l.mode === 'bus' && <div className="trip-step-sub">{l.depart || '—'} → {l.arrive || '—'}</div>}
                    </div>
                  </div>
                ))}
                <div className="row" style={{ marginTop: 4 }}>
                  <button type="button" className="btn ghost small" onClick={() => onNavigate?.('ride')}>Book auto for this leg</button>
                  <button type="button" className="btn ghost small" onClick={() => onNavigate?.('scan')}>Scan driver</button>
                </div>
                {li < trip.legs.length - 1 && (
                  <div className="trip-transfer"><ClockIcon size={13} /> Transfer · about 10 min buffer</div>
                )}
              </div>
            ))}
            <p className="hint" style={{ fontSize: 12 }}>Times are TGSRTC timetable estimates; traffic can shift them.</p>
          </div>
        )}
      </div>

      {/* ---------- live map ---------- */}
      <div className="card">
        <div className="trip-head">
          <h3><RouteIcon size={16} /> Live map</h3>
          <span className="badge">{buses.length} buses</span>
        </div>

        <div className="map-toolbar">
          {(['streets', 'light', 'dark'] as MapTheme[]).map((t) => (
            <button key={t} type="button" className={`chip${theme === t ? ' on' : ''}`} aria-pressed={theme === t} onClick={() => setTheme(t)}>
              {t === 'streets' ? 'Streets' : t === 'light' ? 'Clean' : 'Dark'}
            </button>
          ))}
          <span className="map-toolbar-gap" />
          <button type="button" className={`chip${showBuses ? ' on' : ''}`} aria-pressed={showBuses} onClick={() => setShowBuses((v) => !v)}>Buses</button>
          <button type="button" className={`chip${showStops ? ' on' : ''}`} aria-pressed={showStops} onClick={() => setShowStops((v) => !v)}>Stops</button>
          <button type="button" className={`chip${showSleeping ? ' on' : ''}`} aria-pressed={showSleeping} onClick={() => setShowSleeping((v) => !v)}>Parked</button>
        </div>

        <MapView controls autoFit={false} center={TGSRC_CENTER} markers={allMarkers} height={380} zoom={12} theme={theme} focusId={focusId} />

        <div className="map-legend">
          <span><i className="lg-bus" /> Live bus</span>
          <span><i className="lg-route" /> Route bus</span>
          <span><i className="lg-stop" /> Stop</span>
          <span><i className="lg-sleep" /> Parked (last seen)</span>
        </div>

        <p className="hint" style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
          <span className="live-dot" /> {updatedLabel ? `Updated ${updatedLabel} · ` : ''}moves every 15 s · tap a pin for details
        </p>

        {busesErr && <p className="hint error" role="alert">{busesErr}</p>}

        <div className="field-row single" style={{ marginBottom: 8 }}>
          <ClearInput value={routeInput} onChange={setRouteInput} onKeyDown={(e) => { if (e.key === 'Enter') trackRoute(); }} placeholder="Track a route no. (e.g. 8A)" aria-label="Track route" />
          <button type="button" className="btn ghost small" onClick={trackRoute} disabled={!routeInput.trim()}>Track</button>
          <select value={radiusKm} onChange={(e) => setRadiusKm(Number(e.target.value))} aria-label="Search radius">
            {[5, 15, 25, 60].map((r) => <option key={r} value={r}>{r} km</option>)}
          </select>
        </div>
        {allTracked.length > 0 && (
          <div className="chip-row">
            {allTracked.map((r) => (
              <span key={r} className="via-chip">Route {r}
                {!planRoutes.includes(r) && (
                  <button type="button" aria-label={`Stop tracking ${r}`} onClick={() => setTrackedRoutes((x) => x.filter((y) => y !== r))}><XIcon size={12} /></button>
                )}
              </span>
            ))}
          </div>
        )}

        <div style={{ marginBottom: 8 }}>
          <ClearInput value={listFilter} onChange={setListFilter} placeholder="Filter buses by route or vehicle" aria-label="Filter buses" />
        </div>

        <div className="bus-list">
          {shownBuses.slice(0, 30).map((b) => (
            <div key={b.reg} className="bus-row" style={{ cursor: 'pointer' }} onClick={() => setFocusId('bus-' + b.reg)}>
              <span className="route-chip" style={b.route ? undefined : { background: '#475569' }}>{b.route || 'BUS'}</span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div className="bus-row-reg">{b.reg}</div>
                <div className="bus-row-sub">{b.fix != null && b.fix > 600 ? 'GPS ' + gpsAge(b.fix) : 'Live GPS'}{b.distance != null ? ' · ' + distLabel(b.distance) : ''}</div>
              </div>
              <div className="bus-row-speed">{b.speed != null ? Math.round(b.speed) + ' km/h' : 'stopped'}</div>
            </div>
          ))}
          {shownBuses.length === 0 && !busesErr && <p className="hint">No buses match.</p>}
        </div>
        <p className="hint" style={{ fontSize: 12 }}>The TGSRTC feed doesn’t publish a route number for every bus: tracked routes show theirs, the rest show BUS.</p>
      </div>

      {/* ---------- stops ---------- */}
      <div className="card">
        <div className="trip-head">
          <h3><BusStopIcon size={16} /> Bus stops</h3>
          <button type="button" className="btn ghost small" onClick={() => void loadStops()}>Refresh</button>
        </div>
        <div className="field-row single" style={{ marginBottom: 8 }}>
          <ClearInput value={stopQuery} onChange={setStopQuery} onKeyDown={(e) => { if (e.key === 'Enter') void loadStops(stopQuery); }} placeholder="Search stops (e.g. Charminar)" aria-label="Search stops" />
          <button type="button" className="btn ghost small" onClick={() => void loadStops(stopQuery)}>Search</button>
        </div>
        {stopsErr && <p className="hint error" role="alert">{stopsErr}</p>}
        <div className="bus-list" style={{ maxHeight: 260 }}>
          {shownStops.length === 0 ? (stopsErr ? null : <p className="hint">No stops found.</p>) : shownStops.map((s) => (
            <div key={s.id} className="bus-row" style={{ cursor: 'pointer' }} onClick={() => { setSelectedStop(s); setFocusId('stop-' + s.id); }}>
              <div className="stop-pin" style={{ flexShrink: 0 }}>S</div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div className="bus-row-reg">{s.name}</div>
                <div className="bus-row-sub">{s.routes.length ? s.routes.slice(0, 6).join(', ') : 'tap for departures'}</div>
              </div>
            </div>
          ))}
        </div>
      </div>

      {selectedStop && (
        <div className="card">
          <div className="trip-head">
            <h3><ClockIcon size={16} /> Buses at {selectedStop.name}</h3>
            <button type="button" className="btn ghost small" onClick={() => setSelectedStop(null)}>Close</button>
          </div>
          {depErr && <p className="hint error">{depErr}</p>}
          {deps.length === 0 && !depErr && <p className="hint">No departures in the next hour.</p>}
          {deps.map((d) => (
            <div key={`${d.route}-${d.time}`} className="bus-row" style={{ marginBottom: 6 }}>
              <span className="route-chip">{d.route}</span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div className="bus-row-reg">{d.to || 'Destination'}</div>
                <div className="bus-row-sub">First at {d.time || '—'}</div>
              </div>
              <div className="bus-row-speed" style={{ color: 'var(--primary)' }}>{d.live ? <span className="badge" style={{ marginRight: 4 }}>LIVE</span> : null}{d.mins} min</div>
            </div>
          ))}
          {deps.length > 0 && <p className="hint" style={{ fontSize: 12 }}>LIVE = bus reporting GPS · times from the TGSRTC timetable</p>}
        </div>
      )}

      {/* ---------- trains ---------- */}
      <div className="card">
        <div className="trip-head">
          <h3><TrainIcon size={16} /> Trains & long distance</h3>
          <span className="badge">No live feed</span>
        </div>
        <p className="hint">
          Live train data isn’t available from the TGSRTC source this app uses (it covers buses). For MMTS, suburban and long-distance trains use the official railway services below.
        </p>
        <div className="row">
          <a className="btn ghost small" href="https://enquiry.indianrail.gov.in" target="_blank" rel="noreferrer">National train enquiry</a>
          <a className="btn ghost small" href="https://www.irctc.co.in" target="_blank" rel="noreferrer">Book on IRCTC</a>
        </div>
      </div>
    </div>
  );
}
