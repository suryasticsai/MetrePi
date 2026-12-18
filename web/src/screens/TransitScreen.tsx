import { useEffect, useMemo, useRef, useState } from 'react';
import { MapView } from '../components/MapView';
import type { MapMarker, MapTheme } from '../components/MapView';
import { BusIcon, BusStopIcon, PinIcon, ClockIcon, TrainIcon, PlusIcon, XIcon, RouteIcon, AlertIcon, BellIcon, CarIcon, SparkIcon, BrainIcon } from '../components/Icons';
import { BusyButton, ClearInput } from '../components/ui';
import { toast, haptic } from '../lib/toast';
import {
  tgStops, tgDepartures, tgPlan, tgBuses, tgAlerts, tgRoute, findStop, suggestPlaces, resolvePlace,
  TGSRC_CENTER, formatMins,
} from '../lib/tgSrc';
import type { TGStop, TGDeparture, TGLiveBus, TGPlan, TGAlert } from '../lib/tgSrc';
import type { Tab } from '../components/BottomNav';

interface Props { onNavigate?: (t: Tab) => void }

import { busPinHtml, busPopupHtml, sleepPopupHtml, stopPopupHtml, gpsAge, distanceM, distLabel } from '../lib/busMap';
import {
  loadCrowd, suggestRoute, voteOccupancy, crowdRouteOf, occupancyOf,
  routeSuggestions, todaySummary, OCCUPANCY_META, syncCrowd, shareVote,
  occupancyBreakdown, routeBreakdown,
} from '../lib/crowd';
import type { Occupancy } from '../lib/crowd';
import { parseTransitQuery } from '../lib/transitSearch';
import { getUser } from '../lib/api';
import { getRoute } from '../lib/osrm';
import { loadCommutes, saveCommute, removeCommute, matchCommute, recordCommuteResult, weekStats } from '../lib/commutes';
import { addHandoff, loadHandoffs, removeHandoff, updateHandoff } from '../lib/handoff';
import type { Handoff } from '../lib/handoff';
import { addRoutes, suggestRoutes } from '../lib/routeCatalog';
import { recommendMode } from '../lib/modeAI';
import { askCallAI } from '../lib/ai';
import { useLang, t, placeTe } from '../lib/i18n';
import type { Commute } from '../lib/commutes';
import { loadReminders, addReminder, removeReminder } from '../lib/reminders';
import type { BusReminder } from '../lib/reminders';

const LAST_SEEN_KEY = 'mp.busLastSeen.v1';

interface LastSeen { lat: number; lon: number; bearing?: number; route?: string; ts: number }

function loadLastSeen(): Record<string, LastSeen> {
  try { return JSON.parse(localStorage.getItem(LAST_SEEN_KEY) || '{}') as Record<string, LastSeen>; } catch { return {}; }
}
function saveLastSeen(o: Record<string, LastSeen>) {
  try { localStorage.setItem(LAST_SEEN_KEY, JSON.stringify(o)); } catch { /* storage full/blocked */ }
}

function clockPlus(hhmm: string, add: number): string {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm);
  if (!m) return hhmm;
  const t = (Number(m[1]) * 60 + Number(m[2]) + add) % 1440;
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
}

function clockMinus(hhmm: string, sub: number): string {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm);
  if (!m) return hhmm;
  const t = (Number(m[1]) * 60 + Number(m[2]) - sub + 2880) % 1440;
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

/** "TS07Z4106" → "TS 07 Z 4106" for the plate style. */
const plate = (reg: string) => reg.replace(/^([A-Z]{2})(\d{2})([A-Z]{1,3})(\d+)$/, '$1 $2 $3 $4');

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
    return t === 'light' || t === 'dark' || t === 'warm' || t === 'streets' ? t : 'warm';
  });
  const [showBuses, setShowBuses] = useState(true);
  const [showStops, setShowStops] = useState(true);
  const [showSleeping, setShowSleeping] = useState(true);
  const [focusId, setFocusId] = useState<string | undefined>(undefined);
  const [activeRoute, setActiveRoute] = useState<string | null>(null);
  const [selectedBus, setSelectedBus] = useState<TGLiveBus | null>(null);
  const [timeline, setTimeline] = useState<{ route: string; towards: string; stop: string; stops: Array<{ name: string; time: string; mins: number }> } | null>(null);
  const [timelineErr, setTimelineErr] = useState('');
  const [alerts, setAlerts] = useState<TGAlert[]>([]);
  const [timelineMode, setTimelineMode] = useState<'list' | 'strip'>('list');
  const [crowd, setCrowd] = useState(() => loadCrowd());
  const [suggestDraft, setSuggestDraft] = useState('');
  const [userPos, setUserPos] = useState<{ lat: number; lng: number } | null>(null);
  const [searchCenter, setSearchCenter] = useState<{ lat: number; lng: number } | null>(null);
  const [mapQuery, setMapQuery] = useState('');
  const [mapBusy, setMapBusy] = useState(false);
  const [smartQuery, setSmartQuery] = useState('');
  const [locErr, setLocErr] = useState('');
  const [reminders, setReminders] = useState<BusReminder[]>(() => loadReminders());
  const [onlyReg, setOnlyReg] = useState<string | null>(null);
  const [commutes, setCommutes] = useState<Commute[]>(() => loadCommutes());
  const [arriveBy, setArriveBy] = useState(false);
  const [handoffs, setHandoffs] = useState<Handoff[]>(() => loadHandoffs());
  const [online, setOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine));
  const [routeSug, setRouteSug] = useState<string[]>([]);
  const [busNearStops, setBusNearStops] = useState<TGStop[]>([]);
  const [aiQ, setAiQ] = useState('');
  const [aiA, setAiA] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const [snap, setSnap] = useState<{ reg: string; lat: number; lon: number; path?: number[][] } | null>(null);
  const snapPrev = useRef<{ reg: string; lat: number; lon: number } | null>(null);
  const snapTimer = useRef<number | null>(null);
  const [lang, setLang] = useLang();

  useEffect(() => {
    try { localStorage.setItem('mp.mapTheme', theme); } catch { /* ignore */ }
  }, [theme]);

  // Buses are always shown around the user's current position (until they search elsewhere).
  useEffect(() => {
    if (!navigator.geolocation) { setLocErr('Location is not available on this device.'); return; }
    navigator.geolocation.getCurrentPosition(
      (p) => { setUserPos({ lat: p.coords.latitude, lng: p.coords.longitude }); setLocErr(''); },
      () => setLocErr('Allow location to see buses near you — showing Hyderabad centre for now.'),
      { timeout: 10000, maximumAge: 120000 },
    );
  }, []);

  const mapCenter = searchCenter ?? userPos ?? TGSRC_CENTER;

  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, []);

  // Pull shared crowd reports (everyone's votes) and keep them fresh.
  useEffect(() => {
    let alive = true;
    const run = async () => { const m = await syncCrowd(); if (alive) setCrowd(m); };
    void run();
    const t = window.setInterval(() => void run(), 60000);
    return () => { alive = false; window.clearInterval(t); };
  }, []);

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
        const at = mapCenter;
        const base = await tgBuses({ lat: at.lat, lon: at.lng, radius_m: radiusKm * 1000, limit: 300 });
        let merged = base;
        if (allTracked.length) {
          const per = await Promise.all(
            allTracked.map((r) => tgBuses({ route: r, lat: at.lat, lon: at.lng, radius_m: 80_000, limit: 60 }).catch(() => [] as TGLiveBus[])),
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allTracked, radiusKm, mapCenter.lat, mapCenter.lng]);

  useEffect(() => { setReminders(loadReminders()); }, [buses]);

  // Focused bus: follow the road between the last two GPS fixes instead of a straight hop.
  useEffect(() => {
    if (!onlyReg) {
      snapPrev.current = null;
      setSnap(null);
      if (snapTimer.current) { window.clearInterval(snapTimer.current); snapTimer.current = null; }
      return;
    }
    const bus = buses.find((b) => b.reg === onlyReg);
    if (!bus) return;
    const prev = snapPrev.current;
    snapPrev.current = { reg: bus.reg, lat: bus.lat, lon: bus.lon };
    if (!prev || prev.reg !== bus.reg) {
      setSnap({ reg: bus.reg, lat: bus.lat, lon: bus.lon });
      return;
    }
    if (prev.lat === bus.lat && prev.lon === bus.lon) return;
    void getRoute({ lat: prev.lat, lng: prev.lon }, { lat: bus.lat, lng: bus.lon })
      .then((r) => {
        const path = r.geometry || [];
        const pts = path
          .map((c) => ({ lat: c[1] as number, lon: c[0] as number }))
          .filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lon));
        if (pts.length < 2) { setSnap({ reg: bus.reg, lat: bus.lat, lon: bus.lon }); return; }
        if (snapTimer.current) window.clearInterval(snapTimer.current);
        let i = 0;
        snapTimer.current = window.setInterval(() => {
          i++;
          const p = pts[i];
          if (!p) { if (snapTimer.current) window.clearInterval(snapTimer.current); snapTimer.current = null; return; }
          setSnap({ reg: bus.reg, lat: p.lat, lon: p.lon, path });
        }, 900);
      })
      .catch(() => setSnap({ reg: bus.reg, lat: bus.lat, lon: bus.lon }));
  }, [buses, onlyReg]);

  useEffect(() => () => { if (snapTimer.current) window.clearInterval(snapTimer.current); }, []);

  // nearby stops (or a stop search)
  const loadStops = async (q?: string) => {
    try {
      const at = searchCenter ?? userPos ?? TGSRC_CENTER;
      const s = await tgStops(q || undefined, q ? undefined : at.lat, q ? undefined : at.lng, 30);
      setStops(s);
      addRoutes(s.flatMap((x) => x.routes));
      setStopsErr('');
    } catch (e) {
      setStopsErr(e instanceof Error ? e.message : 'Stops unavailable');
    }
  };
  useEffect(() => { void loadStops(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);

  // Road advisories for Hyderabad (optional).
  useEffect(() => {
    let alive = true;
    tgAlerts({ city: 'hyderabad', limit: 5 })
      .then((a) => { if (alive) setAlerts(a); })
      .catch(() => { /* advisories are optional */ });
    return () => { alive = false; };
  }, []);

  // Which stations is the selected bus near right now?
  useEffect(() => {
    if (!selectedBus) { setBusNearStops([]); return; }
    let alive = true;
    tgStops(undefined, selectedBus.lat, selectedBus.lon, 3)
      .then((list) => { if (alive) setBusNearStops(list); })
      .catch(() => { /* offline */ });
    return () => { alive = false; };
  }, [selectedBus?.reg, selectedBus?.lat, selectedBus?.lon]); // eslint-disable-line react-hooks/exhaustive-deps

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
      setUserPos({ lat: p.coords.latitude, lng: p.coords.longitude });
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

  /** Plan every leg of a multi-stop journey starting at a clock time. */
  async function buildLegs(named: string[], start?: string): Promise<Trip> {
    let clock = start || '';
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
    return { legs, totalMins };
  }

  async function planTrip() {
    const points = [from, ...vias, to].map((s) => s.trim()).filter(Boolean);
    if (points.length < 2) { setTripErr('Enter a start and a destination'); return; }
    setTripBusy(true); setTripErr(''); setTrip(null);
    try {
      const named: string[] = [];
      for (const p of points) named.push(await resolveOrThrow(p));
      let start = time;
      if (arriveBy && time) {
        // Probe with the target time to learn the duration, then leave earlier.
        const probe = await buildLegs(named, time);
        start = clockMinus(time, probe.totalMins);
        toast.info('Arrive by ' + time, 'Leaving around ' + start + '.');
      }
      const built = await buildLegs(named, start);
      setTrip(built);
      addRoutes(built.legs.flatMap((l) => l.plan.legs.filter((x) => x.route).map((x) => x.route!)));
      toast.success('Trip planned', `${built.legs.length} leg${built.legs.length === 1 ? '' : 's'} · ${formatMins(built.totalMins)} total`);
      haptic();
      // Commute Arena: compare this run with your saved commute.
      const first = built.legs[0];
      const last = built.legs[built.legs.length - 1];
      const saved = first && last ? matchCommute(first.from, last.to) : undefined;
      if (saved) {
        const res = recordCommuteResult(saved.id, built.totalMins);
        setCommutes(loadCommutes());
        if (res && !res.isFirst) {
          if (res.isBest) toast.success('New best time!', `${saved.name} · ${formatMins(built.totalMins)}`);
          else toast.info('Commute logged', `${saved.name} · ${formatMins(built.totalMins)} (${res.delta > 0 ? '+' : ''}${res.delta} min vs best)`);
        }
      }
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

  function trackRoute(routeArg?: string) {
    const r = (routeArg || routeInput).trim().toUpperCase();
    if (!r) return;
    addRoutes([r]);
    setRouteSug([]);
    if (trackedRoutes.includes(r)) { setActiveRoute(r); toast.info(`Route ${r} already tracked`); return; }
    setTrackedRoutes((x) => [...x, r]);
    setActiveRoute(r);
    setRouteInput('');
    toast.success(`Tracking route ${r}`, 'Its buses now show the route number on the map.');
    haptic();
  }

  function selectBus(b: TGLiveBus) {
    setSelectedBus(b);
    setFocusId('bus-' + b.reg);
    haptic();
  }

  function followBus(b: TGLiveBus) {
    if (b.route) {
      setTrackedRoutes((x) => (x.includes(b.route!) ? x : [...x, b.route!]));
      setActiveRoute(b.route);
      toast.success(`Following ${b.route}`, 'Only this route stays on the map.');
    } else {
      setFocusId('bus-' + b.reg);
      toast.info('Following this bus', 'The map is centred on its live position.');
    }
    haptic();
  }

  async function searchMap() {
    const q = mapQuery.trim();
    if (!q) return;
    setMapBusy(true);
    try {
      const r = await findStop(q);
      if (!r) {
        const sug = await suggestPlaces(q).catch(() => []);
        toast.error('Place not found', sug.length ? `Did you mean ${sug.slice(0, 3).join(', ')}?` : 'Try a landmark or stop name.');
        return;
      }
      setSearchCenter({ lat: r.lat, lng: r.lon });
      toast.success('Map moved', `Showing buses around ${r.name}.`);
      haptic();
    } catch (e) {
      toast.error('Search failed', e instanceof Error ? e.message : 'Try again.');
    } finally { setMapBusy(false); }
  }

  /** One box that understands "8A live", "buses near Uppal", "from X to Y". */
  async function runSmart() {
    const q = smartQuery.trim();
    if (!q) return;
    const intent = parseTransitQuery(q);
    if (intent.kind === 'route') {
      const r = intent.route;
      setTrackedRoutes((x) => (x.includes(r) ? x : [...x, r]));
      setActiveRoute(r);
      toast.success(`Route ${r}`, 'Showing its live buses on the map.');
      haptic();
      return;
    }
    if (intent.kind === 'plan') {
      setFrom(intent.from);
      setTo(intent.to);
      toast.info('Journey filled', 'Review it and tap Plan trip.');
      haptic();
      return;
    }
    if (intent.kind === 'stop') {
      setStopQuery(intent.place);
      await loadStops(intent.place);
      toast.success('Stops updated', `Searching stops for ${intent.place}.`);
      return;
    }
    if (intent.kind === 'place') {
      const r = await findStop(intent.place);
      if (r) {
        setSearchCenter({ lat: r.lat, lng: r.lon });
        toast.success('Map moved', `Showing buses around ${r.name}.`);
        haptic();
      } else {
        toast.error('Place not found', 'Try a landmark or stop name.');
      }
    }
  }

  function requestReminder(b: TGLiveBus, radiusM: number) {
    if ('Notification' in window && Notification.permission === 'default') void Notification.requestPermission();
    const at = userPos ?? { lat: b.lat, lng: b.lon };
    const item = addReminder({
      reg: b.reg, route: b.route || undefined, lat: at.lat, lon: at.lng, radiusM,
      note: `${b.route || 'Bus ' + b.reg} within ${radiusM < 1000 ? radiusM + ' m' : radiusM / 1000 + ' km'}`,
    });
    setReminders(loadReminders());
    toast.success('Reminder set', item.note);
    haptic();
  }

  /** Watch a bus and get pinged before your stop so an auto is ready. */
  function createHandoff(busRoute: string, alight: string, finalTo: string) {
    const h = addHandoff({ busRoute, alight, finalTo, radiusM: 1500 });
    setHandoffs(loadHandoffs());
    toast.success('Bus-to-Auto handoff set', `Watching ${busRoute || 'the bus'} · I'll alert you 1.5 km before ${alight}.`);
    haptic();
    void tgStops(alight, undefined, undefined, 1)
      .then((st) => {
        const first = st[0];
        if (first) updateHandoff(h.id, { stopLat: first.lat, stopLon: first.lon });
      })
      .catch(() => { /* the watcher resolves it later */ });
  }

  async function bookHandoff(h: Handoff) {
    try {
      const [a, b] = await Promise.all([findStop(h.alight), findStop(h.finalTo)]);
      if (!a || !b) throw new Error('Stop not found');
      sessionStorage.setItem('mp.handoffPrefill', JSON.stringify({
        pickup: { label: a.name, lat: a.lat, lng: a.lon },
        drop: { label: b.name, lat: b.lat, lng: b.lon },
      }));
      removeHandoff(h.id);
      setHandoffs(loadHandoffs());
      toast.success('Auto request ready', `${a.name} → ${b.name}`);
      onNavigate?.('ride');
    } catch {
      toast.error('Could not prepare the auto', 'Open Ride and enter the stops manually.');
      onNavigate?.('ride');
    }
  }

  async function askBusAI() {
    if (!selectedBus || !aiQ.trim() || aiBusy) return;
    setAiBusy(true); setAiA('');
    try {
      const near = busNearStops[0];
      const ctx = `Bus registration ${selectedBus.reg}, route ${routeOf(selectedBus) || 'unknown'}, speed ${selectedBus.speed ?? 0} km/h, GPS age ${selectedBus.fix ?? 0} seconds, occupancy ${OCCUPANCY_META[occOf(selectedBus)].label}, near ${near ? near.name : 'unknown stop'} in Hyderabad, India.`;
      const ans = await askCallAI(`You are MetrePi's bus assistant in Hyderabad. Context: ${ctx} Question: ${aiQ}. Answer in 1-3 short sentences, plain English.`);
      setAiA(ans);
    } catch (e) {
      toast.error('AI unavailable', e instanceof Error ? e.message : 'Try again.');
    } finally { setAiBusy(false); }
  }

  async function openTimeline(route: string, stopName: string) {
    setTimelineErr('');
    try {
      const d: any = await tgRoute(route);
      const dirs: any[] = d?.directions || [];
      const dir = dirs.find((x) => (x.stops || []).some((s: any) => s.name === stopName)) || dirs[0];
      if (!dir) throw new Error(`No details for route ${route}`);
      const idx = (dir.stops || []).findIndex((s: any) => s.name === stopName);
      const start = idx >= 0 ? idx : 0;
      const base = Number(dir.stops[start]?.min_from_start || 0);
      const now = Date.now();
      const stops = (dir.stops || []).slice(start).map((s: any) => {
        const mins = Math.max(0, Number(s.min_from_start || 0) - base);
        return { name: String(s.name), mins, time: new Date(now + mins * 60000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) };
      });
      setTimeline({ route, towards: String(dir.towards || ''), stop: stopName, stops });
      toast.success(`Route ${route} timeline`, `${stops.length} stops from ${stopName}`);
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Route details unavailable';
      setTimelineErr(msg);
      toast.error('Could not load route', msg);
    }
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

  const visibleBuses = activeRoute ? buses.filter((b) => b.route === activeRoute) : buses;
  const routeOf = (b: TGLiveBus) => b.route || crowdRouteOf(b.reg, crowd);
  const occOf = (b: TGLiveBus) => occupancyOf(b.reg, crowd, { lat: b.lat, lon: b.lon });
  const myRole = getUser()?.role === 'driver' ? 'driver' : 'passenger';
  // Tapping a route number isolates that bus on the map.
  const shownOnMap = onlyReg ? buses.filter((b) => b.reg === onlyReg) : visibleBuses;

  const busMarkers: MapMarker[] = showBuses ? shownOnMap.map((b) => {
    const at = onlyReg && snap && snap.reg === b.reg ? snap : null;
    const pin = { ...b, lat: at?.lat ?? b.lat, lon: at?.lon ?? b.lon, route: routeOf(b), occupancy: occOf(b) };
    return {
      id: 'bus-' + b.reg,
      lat: pin.lat,
      lng: pin.lon,
      kind: 'driver' as const,
      label: b.reg,
      html: busPinHtml(pin),
      popupHtml: busPopupHtml(pin),
      size: [56, 40] as [number, number],
      anchor: [28, 34] as [number, number],
      markerClass: 'bus-marker',
    };
  }) : [];

  const sleepMarkers: MapMarker[] = showSleeping ? sleeping.map(([reg, s]) => ({
    id: 'sleep-' + reg,
    lat: s.lat,
    lng: s.lon,
    kind: 'sleep' as const,
    label: reg,
    html: busPinHtml({ reg, lat: s.lat, lon: s.lon, bearing: s.bearing, route: s.route }, true),
    popupHtml: sleepPopupHtml(reg, s),
    size: [56, 40],
    anchor: [28, 34],
    markerClass: 'bus-marker',
  })) : [];

  const allMarkers = [...stopMarkers, ...busMarkers, ...sleepMarkers];

  const filter = listFilter.trim().toLowerCase();
  const shownBuses = filter
    ? visibleBuses.filter((b) => b.reg.toLowerCase().includes(filter) || (b.route || '').toLowerCase().includes(filter))
    : visibleBuses;
  const shownStops = stops;

  const updatedLabel = updatedAt ? new Date(updatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '';
  const crowdSummary = todaySummary(crowd);
  const activeReminders = reminders.filter((r) => !r.done);
  const modeAdvice = (() => {
    if (!trip) return null;
    const first = trip.legs[0];
    const last = trip.legs[trip.legs.length - 1];
    const saved = first && last ? matchCommute(first.from, last.to, commutes) : undefined;
    const hist = saved?.history || [];
    const avg = hist.length ? hist.reduce((sum, h) => sum + h.mins, 0) / hist.length : undefined;
    const walk = trip.legs.reduce((sum, l) => sum + l.plan.legs.filter((x) => x.mode === 'walk').reduce((a, x) => a + x.mins, 0), 0);
    return recommendMode({ hour: new Date().getHours(), busLegs: trip.legs.reduce((sum, l) => sum + l.plan.buses, 0), totalMins: trip.totalMins, walkMins: walk, hasRoute: true, savedAvgMins: avg });
  })();
  const nearCount = buses.filter((b) => (b.distance ?? Infinity) < 2000).length;

  return (
    <div className="screen">
      {/* ---------- journey planner ---------- */}
      <div className="card">
        <div className="trip-head">
          <h2><BusIcon size={18} /> {t('title', lang)}</h2>
          <span className="badge">Buses + Auto</span>
        </div>
        <p className="hint">{t('subtitle', lang)}</p>
        <div className="chip-row" style={{ margin: '4px 0 8px' }}>
          <button type="button" className={`chip${lang === 'en' ? ' on' : ''}`} aria-pressed={lang === 'en'} onClick={() => setLang('en')}>English</button>
          <button type="button" className={`chip${lang === 'te' ? ' on' : ''}`} aria-pressed={lang === 'te'} onClick={() => setLang('te')}>తెలుగు</button>
        </div>

        <div className="field-row single" style={{ marginBottom: 8 }}>
          <ClearInput value={from} onChange={setFrom} placeholder={t('from', lang)} aria-label="From" />
          <button type="button" className="btn icon small" aria-label="Use my location for From" onClick={() => void useMyLocation('from')}><PinIcon size={14} /></button>
        </div>
        <div className="field-row single" style={{ marginBottom: 8 }}>
          <ClearInput value={to} onChange={setTo} placeholder={t('to', lang)} aria-label="To" />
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
            <ClearInput value={viaInput} onChange={setViaInput} onKeyDown={(e) => { if (e.key === 'Enter') addVia(); }} placeholder={t('via', lang)} aria-label="Via place" />
            <button type="button" className="btn ghost small" onClick={addVia} disabled={!viaInput.trim()}><PlusIcon size={13} /> {t('add', lang)}</button>
          </div>
        )}

        <div className="chip-row" style={{ marginBottom: 6 }}>
          <button type="button" className={`chip${arriveBy ? '' : ' on'}`} aria-pressed={!arriveBy} onClick={() => setArriveBy(false)}>{t('leaveNow', lang)}</button>
          <button type="button" className={`chip${arriveBy ? ' on' : ''}`} aria-pressed={arriveBy} onClick={() => setArriveBy(true)}>{t('arriveBy', lang)}</button>
          {commutes.map((c) => (
            <span key={c.id} className="via-chip">
              <button type="button" className="commute-btn" onClick={() => { setFrom(c.from); setTo(c.to); setVias(c.vias); toast.info('Commute loaded', c.name); }}>
                {c.name}
              </button>
              <button type="button" aria-label={`Remove ${c.name}`} onClick={() => { removeCommute(c.id); setCommutes(loadCommutes()); }}><XIcon size={12} /></button>
            </span>
          ))}
        </div>

        <div className="field-row single" style={{ marginBottom: 8 }}>
          <input type="time" value={time} onChange={(e) => setTime(e.target.value)} placeholder={arriveBy ? 'Arrive by' : 'Leave at'} aria-label={arriveBy ? 'Arrive by' : 'Leave at'} />
          <BusyButton className="primary" busy={tripBusy} busyLabel={t('planning', lang)} onClick={() => void planTrip()}>{t('planTrip', lang)}</BusyButton>
          {time && <button type="button" className="btn ghost small" onClick={() => setTime('')}>Clear</button>}
        </div>
        {from.trim() && to.trim() && (
          <div className="row" style={{ marginBottom: 8 }}>
            <button type="button" className="btn ghost small" onClick={() => {
              saveCommute({ from: from.trim(), to: to.trim(), vias });
              setCommutes(loadCommutes());
              toast.success('Commute saved', 'One tap loads it next time.');
            }}>Save as my commute</button>
          </div>
        )}
        {locNote && <p className="hint" style={{ fontSize: 12 }}>{locNote}</p>}
        {tripErr && <p className="hint error" role="alert">{tripErr}</p>}

        {trip && (
          <div className="trip-plan">
            <div className="trip-summary">
              <span><b>{formatMins(trip.totalMins)}</b> total</span>
              <span><b>{trip.legs.reduce((s, l) => s + l.plan.buses, 0)}</b> buses</span>
              <span><b>{trip.legs.length - 1}</b> transfers</span>
            </div>
            {modeAdvice && (
              <div className={`mode-advice ${modeAdvice.mode}`}>
                <div className="mode-head"><SparkIcon size={13} /> <b>{modeAdvice.title}</b></div>
                <ul>{modeAdvice.why.map((w, i) => <li key={i}>{w}</li>)}</ul>
                {modeAdvice.mode !== 'bus' && (
                  <button type="button" className="btn ghost small" onClick={() => onNavigate?.('ride')}>Book an auto</button>
                )}
              </div>
            )}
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
                      {l.mode === 'bus' && (
                        <button type="button" className="btn ghost small" style={{ marginTop: 4 }} onClick={() => createHandoff(l.route || '', l.to || '', trip.legs[trip.legs.length - 1]?.to || to)}>
                          <CarIcon size={12} /> Auto at {l.to}
                        </button>
                      )}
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

      {/* ---------- handoffs ---------- */}
      {handoffs.filter((h) => !h.done).length > 0 && (
        <div className="card">
          <div className="trip-head">
            <h3><CarIcon size={16} /> Bus-to-Auto handoffs</h3>
            <span className="badge">{handoffs.filter((h) => !h.done).length} watching</span>
          </div>
          {handoffs.filter((h) => !h.done).map((h) => (
            <div key={h.id} className="bus-row" style={{ marginBottom: 6 }}>
              <span className="route-chip">{h.busRoute || 'Bus'}</span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div className="bus-row-reg">Get off at {h.alight} → auto to {h.finalTo}</div>
                <div className="bus-row-sub">{h.notified ? 'Bus is near your stop' : `Watching · alert ${h.radiusM / 1000} km before`}</div>
              </div>
              <button type="button" className="btn ghost small" onClick={() => void bookHandoff(h)}>Book auto</button>
              <button type="button" className="icon-btn" aria-label="Cancel handoff" onClick={() => { removeHandoff(h.id); setHandoffs(loadHandoffs()); toast.info('Handoff cancelled'); }}>
                <XIcon size={13} />
              </button>
            </div>
          ))}
          <p className="hint" style={{ fontSize: 12 }}>Checked every minute while the app is open; you get a notification when the bus is close.</p>
        </div>
      )}

      {/* ---------- commute arena ---------- */}
      {commutes.length > 0 && (() => {
        let runs = 0;
        let mins = 0;
        for (const c of commutes) { const w = weekStats(c); runs += w.runs; mins += w.totalMins; }
        return (
          <div className="card">
            <div className="trip-head">
              <h3><SparkIcon size={16} /> Commute Arena</h3>
              <span className="badge">This week</span>
            </div>
            {commutes.map((c) => {
              const w = weekStats(c);
              return (
                <div key={c.id} className="arena-row">
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <b>{c.name}</b>
                    <div className="bus-row-sub">
                      {w.runs} run{w.runs === 1 ? '' : 's'} this week
                      {c.bestMins ? ` · best ${formatMins(c.bestMins)}` : ''}
                      {c.lastMins ? ` · last ${formatMins(c.lastMins)}` : ''}
                    </div>
                  </div>
                  <button type="button" className="btn ghost small" onClick={() => { setFrom(c.from); setTo(c.to); setVias(c.vias); toast.info('Commute loaded', c.name); }}>Plan</button>
                </div>
              );
            })}
            <p className="hint" style={{ fontSize: 12 }}>
              Weekly wrapped: {runs} run{runs === 1 ? '' : 's'} · {formatMins(mins)} on the road. Plan a saved commute to log a run and beat your best.
            </p>
          </div>
        );
      })()}

      {/* ---------- live map ---------- */}
      <div className="card">
        <div className="trip-head">
          <h3><RouteIcon size={16} /> {t('liveMap', lang)}</h3>
          <span className="badge">{nearCount} within 2 km · {searchCenter ? 'search' : userPos ? 'near you' : 'Hyderabad'}</span>
        </div>

        <div className="field-row single" style={{ marginBottom: 6 }}>
          <ClearInput value={smartQuery} onChange={setSmartQuery} onKeyDown={(e) => { if (e.key === 'Enter') void runSmart(); }} placeholder={t('smartSearch', lang) + ': "8A live", "buses near Uppal"'} aria-label="Smart search" />
          <button type="button" className="btn ghost small" onClick={() => void runSmart()} disabled={!smartQuery.trim()}>Go</button>
        </div>
        <p className="hint" style={{ fontSize: 11, margin: '0 0 6px' }}>Smart search understands route numbers, places and “from X to Y”.</p>

        <div className="field-row single" style={{ marginBottom: 6 }}>
          <ClearInput value={mapQuery} onChange={setMapQuery} onKeyDown={(e) => { if (e.key === 'Enter') void searchMap(); }} placeholder={t('searchPlace', lang)} aria-label="Search map" />
          <button type="button" className="btn ghost small" onClick={() => void searchMap()} disabled={!mapQuery.trim() || mapBusy}>{mapBusy ? '…' : 'Search'}</button>
          {(searchCenter || userPos) && (
            <button type="button" className="btn ghost small" onClick={() => { setSearchCenter(null); toast.info('Back to your location'); }}>Near me</button>
          )}
        </div>
        {locErr && <p className="hint" style={{ fontSize: 12 }}>{locErr}</p>}

        <div className="map-toolbar">
          {(['streets', 'warm', 'light', 'dark'] as MapTheme[]).map((t) => (
            <button key={t} type="button" className={`chip${theme === t ? ' on' : ''}`} aria-pressed={theme === t} onClick={() => setTheme(t)}>
              {t === 'streets' ? 'Streets' : t === 'warm' ? 'Warm' : t === 'light' ? 'Clean' : 'Dark'}
            </button>
          ))}
          <span className="map-toolbar-gap" />
          <button type="button" className={`chip${showBuses ? ' on' : ''}`} aria-pressed={showBuses} onClick={() => setShowBuses((v) => !v)}>Buses</button>
          <button type="button" className={`chip${showStops ? ' on' : ''}`} aria-pressed={showStops} onClick={() => setShowStops((v) => !v)}>Stops</button>
          <button type="button" className={`chip${showSleeping ? ' on' : ''}`} aria-pressed={showSleeping} onClick={() => setShowSleeping((v) => !v)}>Parked</button>
          <span className={`conn-chip ${online ? 'on' : 'off'}`}><i /> {online ? 'Online' : 'Offline'}</span>
        </div>

        <div className="chip-row" style={{ margin: '6px 0 2px' }}>
          <button type="button" className={`chip${activeRoute ? '' : ' on'}`} aria-pressed={!activeRoute} onClick={() => setActiveRoute(null)}>All buses</button>
          {allTracked.map((r) => {
            const n = buses.filter((b) => b.route === r).length;
            return (
              <button key={r} type="button" className={`chip${activeRoute === r ? ' on' : ''}`} aria-pressed={activeRoute === r} onClick={() => setActiveRoute(activeRoute === r ? null : r)}>
                Route {r} <span className="chip-count">{n}</span>
              </button>
            );
          })}
          {allTracked.length === 0 && <span className="hint" style={{ fontSize: 11, alignSelf: 'center' }}>Track a route below to filter it on the map.</span>}
          {(activeRoute || onlyReg || listFilter || searchCenter) && (
            <button type="button" className="chip" onClick={() => { setActiveRoute(null); setOnlyReg(null); setListFilter(''); setSearchCenter(null); toast.info('Filters cleared'); }}>
              Clear filters
            </button>
          )}
        </div>

        {onlyReg && (
          <div className="chip-row">
            <span className="via-chip">
              Only {routeOf(buses.find((b) => b.reg === onlyReg) || { reg: onlyReg } as TGLiveBus) || 'this bus'} · {plate(onlyReg)}
              <button type="button" aria-label="Show all buses" onClick={() => { setOnlyReg(null); toast.info('Showing all buses'); }}><XIcon size={12} /></button>
            </span>
          </div>
        )}

        <MapView controls autoFit={false} center={mapCenter} markers={allMarkers} route={snap?.path} height={380} zoom={13} theme={theme} focusId={focusId} />

        <div className="map-legend">
          <span><i className="lg-bus" /> Live bus</span>
          <span><i className="lg-route" /> Route bus</span>
          <span><i className="lg-stop" /> Stop</span>
          <span><i className="lg-sleep" /> Parked (last seen)</span>
        </div>

        <p className="hint" style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
          <span className="live-dot" /> {updatedLabel ? `Updated ${updatedLabel} · ` : ''}moves every 15 s · tap a pin for details
        </p>
        {!online && <p className="hint" style={{ fontSize: 12 }}>Offline: showing the last saved transit data.</p>}

        {busesErr && <p className="hint error" role="alert">{busesErr}</p>}

        <div className="field-row single" style={{ marginBottom: 8 }}>
          <span className="route-input-wrap">
            <ClearInput
              value={routeInput}
              onChange={(v) => { setRouteInput(v); setRouteSug(suggestRoutes(v)); }}
              onFocus={() => setRouteSug(suggestRoutes(routeInput))}
              onKeyDown={(e) => { if (e.key === 'Enter') trackRoute(); if (e.key === 'Escape') setRouteSug([]); }}
              placeholder="Track a route no. (e.g. 8A)"
              aria-label="Track route"
            />
            {routeSug.length > 0 && (
              <ul className="route-sug" role="listbox" aria-label="Route suggestions">
                {routeSug.map((r) => (
                  <li key={r}>
                    <button type="button" role="option" aria-selected={false} onClick={() => trackRoute(r)}>
                      <span className="route-chip" style={{ minWidth: 28 }}>{r}</span>
                      <span>Track route {r}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </span>
          <button type="button" className="btn ghost small" onClick={() => trackRoute()} disabled={!routeInput.trim()}>Track</button>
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

        <div className="bus-strip" aria-label="Live buses">
          {shownBuses.slice(0, 24).map((b) => {
            const occ = OCCUPANCY_META[occOf(b)];
            const rt = routeOf(b);
            return (
              <div
                key={b.reg}
                role="button"
                tabIndex={0}
                className={`bus-card${selectedBus?.reg === b.reg ? ' on' : ''}${onlyReg === b.reg ? ' iso' : ''}`}
                onClick={() => selectBus(b)}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); selectBus(b); } }}
              >
                <span className="bus-card-top">
                  <button
                    type="button"
                    className="route-chip"
                    style={rt ? undefined : { background: '#475569' }}
                    title="Show only this bus on the map"
                    aria-label={`Show only ${rt || 'this bus'} on the map`}
                    onClick={(e) => {
                      e.stopPropagation();
                      setOnlyReg(b.reg);
                      setSelectedBus(b);
                      setFocusId('bus-' + b.reg);
                      toast.info(rt ? `Only route ${rt}` : 'Only this bus', 'Tap “Show all” to bring every bus back.');
                    }}
                  >{rt || 'Bus'}</button>
                  <span className="bus-card-live"><i className="live-dot" /> live</span>
                </span>
                <span className="bus-plate">{plate(b.reg)}</span>
                <span className="bus-card-meta">
                  <span className="speed-chip">{b.speed != null ? Math.round(b.speed) + ' km/h' : 'stopped'}</span>
                  <span className="occ-inline" title={occ.label}><i className="occ-dot" style={{ background: occ.color }} />{occ.short}</span>
                </span>
              </div>
            );
          })}
          {shownBuses.length === 0 && !busesErr && <p className="hint">No buses match.</p>}
        </div>
        <p className="hint" style={{ fontSize: 12 }}>The TGSRTC feed doesn’t publish a route number for every bus: tracked routes show theirs, the rest show Bus.</p>

        {selectedBus && (() => {
          const rt = routeOf(selectedBus);
          const occ = OCCUPANCY_META[occOf(selectedBus)];
          const suggestions = routeSuggestions(selectedBus.reg, crowd);
          const occBd = occupancyBreakdown(selectedBus.reg, crowd, { lat: selectedBus.lat, lon: selectedBus.lon });
          const routeBd = routeBreakdown(selectedBus.reg, crowd);
          return (
          <div className="bus-detail">
            <div className="bus-detail-head">
              <span className="route-badge">{rt || 'Bus'}</span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <b>{rt ? `Route ${rt}` : 'City bus'}</b>
                <div className="hint" style={{ margin: 0, fontSize: 12 }}>
                  {occ.label}{rt && !selectedBus.route ? ' · route from crowd' : ''}
                  {busNearStops[0] ? ` · near ${busNearStops[0].name}` : ''}
                </div>
              </div>
              <span className="bus-card-live"><i className="live-dot" /> live</span>
              <button type="button" className="icon-btn" aria-label="Close bus details" onClick={() => setSelectedBus(null)}><XIcon size={14} /></button>
            </div>
            <div className="bus-detail-chips">
              <span className="bus-plate">{plate(selectedBus.reg)}</span>
              <span className="speed-chip">{selectedBus.speed != null ? Math.round(selectedBus.speed) + ' km/h' : 'stopped'}</span>
              <span className="hint" style={{ margin: 0 }}>GPS {selectedBus.fix != null ? gpsAge(selectedBus.fix) : 'live'}</span>
            </div>
            {busNearStops.length > 0 && (
              <p className="hint" style={{ fontSize: 12, margin: '0 0 6px' }}>
                Currently near: {busNearStops.slice(0, 2).map((st) => `${st.name} (${distLabel(distanceM({ lat: selectedBus.lat, lon: selectedBus.lon }, { lat: st.lat, lon: st.lon }))})`).join(' · ')}
              </p>
            )}
            <div className="bus-detail-actions">
              <BusyButton className="primary" onClick={() => followBus(selectedBus)}>Follow this bus</BusyButton>
              <button type="button" className="btn ghost small" onClick={() => {
                const next = onlyReg === selectedBus.reg ? null : selectedBus.reg;
                setOnlyReg(next);
                setFocusId('bus-' + selectedBus.reg);
                toast.info(next ? 'Showing only this bus' : 'Showing all buses');
              }}>{onlyReg === selectedBus.reg ? 'Show all buses' : 'Only this bus'}</button>
              <button type="button" className="btn ghost small" onClick={() => {
                const text = `${selectedBus.lat.toFixed(5)},${selectedBus.lon.toFixed(5)}`;
                if (navigator.clipboard?.writeText) void navigator.clipboard.writeText(text).then(() => toast.success('Coordinates copied', text)).catch(() => toast.error('Could not copy'));
                else toast.error('Could not copy');
                haptic();
              }}>Copy position</button>
              <button type="button" className="btn ghost small" onClick={() => {
                const lat = selectedBus.lat.toFixed(5);
                const lon = selectedBus.lon.toFixed(5);
                const link = `https://maps.reclaim.city/tgsrtc/?stop=${lat},${lon}`;
                if (navigator.share) { void navigator.share({ title: `Bus ${routeOf(selectedBus) || selectedBus.reg}`, text: `Live bus position ${lat}, ${lon}`, url: link }).catch(() => {}); return; }
                if (navigator.clipboard?.writeText) void navigator.clipboard.writeText(link).then(() => toast.success('Live link copied', link)).catch(() => toast.error('Could not copy'));
                else toast.error('Could not share');
              }}>Share</button>
            </div>

            <div className="crowd-box">
              <div className="crowd-label"><PlusIcon size={12} /> How full is this bus?</div>
              <div className="occ-btns">
                {(['seats', 'busy', 'full'] as Occupancy[]).map((o) => (
                  <button key={o} type="button" className={`occ-btn${o}${occOf(selectedBus) === o ? ' on' : ''}`} onClick={() => {
                    setCrowd(voteOccupancy(selectedBus.reg, o, { pos: { lat: selectedBus.lat, lon: selectedBus.lon }, role: myRole }));
                    void shareVote(selectedBus.reg, { lat: selectedBus.lat, lon: selectedBus.lon }).then((ok) =>
                      ok ? toast.success('Shared with everyone', OCCUPANCY_META[o].label) : toast.info('Saved on this device', 'It will be shared when the backend is reachable.'));
                    haptic();
                  }}>
                    <i className="occ-dot" style={{ background: OCCUPANCY_META[o].color }} /> {OCCUPANCY_META[o].short}
                  </button>
                ))}
              </div>
              {myRole === 'driver' && <p className="hint" style={{ fontSize: 11 }}>Driver account: your confirmation counts 2.5×.</p>}
              {occBd.total > 0 ? (
                <div className="conf">
                  <div className="conf-head"><span>{occBd.total} report{occBd.total === 1 ? '' : 's'} · {occBd.confidence}% agree{occBd.percentile != null ? ` · top ${Math.max(1, 100 - occBd.percentile)}%` : ''}</span><b>{OCCUPANCY_META[(occBd.leader as Occupancy) || 'none'].short}</b></div>
                  <div className="conf-bar"><i style={{ width: `${occBd.confidence}%`, background: OCCUPANCY_META[(occBd.leader as Occupancy) || 'none'].color }} /></div>
                </div>
              ) : (
                <p className="hint" style={{ fontSize: 11 }}>No occupancy reports yet for this bus.</p>
              )}

              <div className="field-row single" style={{ marginTop: 8 }}>
                <ClearInput value={suggestDraft} onChange={setSuggestDraft} placeholder="Missing route no.? Suggest it" aria-label="Suggest route number" />
                <button type="button" className="btn ghost small" disabled={!suggestDraft.trim()} onClick={() => {
                  const r = suggestDraft.trim().toUpperCase();
                  setCrowd(suggestRoute(selectedBus.reg, r, { lat: selectedBus.lat, lon: selectedBus.lon }, myRole));
                  void shareVote(selectedBus.reg, { lat: selectedBus.lat, lon: selectedBus.lon }).then((ok) =>
                    ok ? toast.success('Route shared', `${r} is visible to everyone.`) : toast.info('Saved on this device', 'It will be shared when the backend is reachable.'));
                  setSuggestDraft('');
                  haptic();
                }}><PlusIcon size={12} /> Suggest</button>
              </div>
              {routeBd.total > 0 && (
                <div className="conf">
                  <div className="conf-head"><span>{routeBd.total} route report{routeBd.total === 1 ? '' : 's'} · {routeBd.confidence}% agree</span><b>{routeBd.leader}</b></div>
                  <div className="conf-bar"><i style={{ width: `${routeBd.confidence}%`, background: '#0b6b3a' }} /></div>
                </div>
              )}
              {suggestions.length > 0 && (
                <p className="hint" style={{ fontSize: 12 }}>Crowd says: {suggestions.map((s) => `${s.route} (${s.votes})`).join(', ')}</p>
              )}
              <div className="remind-box">
                <div className="crowd-label"><BellIcon size={12} /> Remind me when it’s near</div>
                <div className="occ-btns">
                  {[500, 1000, 2000].map((m) => (
                    <button key={m} type="button" className="occ-btn" onClick={() => requestReminder(selectedBus, m)}>
                      <BellIcon size={12} /> {m < 1000 ? `${m} m` : `${m / 1000} km`}
                    </button>
                  ))}
                </div>
              </div>

              <div className="ai-bus">
                <div className="crowd-label"><BrainIcon size={12} /> Ask AI about this bus</div>
                <div className="field-row single">
                  <ClearInput value={aiQ} onChange={setAiQ} onKeyDown={(e) => { if (e.key === 'Enter') void askBusAI(); }} placeholder="e.g. Is it heading towards Uppal?" aria-label="Ask AI about this bus" />
                  <button type="button" className="btn ghost small" disabled={!aiQ.trim() || aiBusy} onClick={() => void askBusAI()}>{aiBusy ? '…' : 'Ask'}</button>
                </div>
                {aiA && <p className="ai-answer">{aiA}</p>}
              </div>
            </div>

            {buses.filter((x) => x.reg !== selectedBus.reg).length > 0 && (
              <>
                <h4 className="bus-detail-sub">{rt ? `Also on route ${rt}` : 'Also nearby'}</h4>
                <div className="bus-strip mini">
                  {buses.filter((x) => x.reg !== selectedBus.reg).slice(0, 10).map((x) => (
                    <button key={x.reg} type="button" className="bus-mini" onClick={() => { selectBus(x); }}>
                      <span className="bus-mini-icon"><BusIcon size={14} /></span>
                      <span style={{ minWidth: 0 }}>
                        <b>{routeOf(x) || x.reg}</b>
                        <small>moving · {x.fix != null ? gpsAge(x.fix) : 'live'}</small>
                      </span>
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
          );
        })()}
      </div>

      {/* ---------- crowd reports ---------- */}
      <div className="card">
        <div className="trip-head">
          <h3><BusIcon size={16} /> Today’s crowd reports</h3>
          <span className="badge">On this device</span>
        </div>
        <p className="hint">Passengers suggest missing route numbers and how full a bus is. Reports help fill the gaps in the TGSRTC feed.</p>
        <div className="crowd-summary">
          <span className="crowd-pill"><b>{crowdSummary.routeReports}</b> route reports</span>
          <span className="crowd-pill"><b>{crowdSummary.occReports}</b> occupancy reports</span>
          {(['seats', 'busy', 'full'] as Occupancy[]).map((o) => (
            <span key={o} className="crowd-pill">
              <i className="occ-dot" style={{ background: OCCUPANCY_META[o].color }} /> {OCCUPANCY_META[o].short} <b>{crowdSummary.byOcc[o]}</b>
            </span>
          ))}
        </div>
        <p className="hint" style={{ fontSize: 12 }}>Tap any bus pin or card to add your report. Bus colour: blue = no info, green = seats, orange = busy, red = full.</p>
      </div>

      {activeReminders.length > 0 && (
        <div className="card">
          <div className="trip-head">
            <h3><BellIcon size={16} /> Bus reminders</h3>
            <span className="badge">{activeReminders.length} active</span>
          </div>
          {activeReminders.map((r) => (
            <div key={r.id} className="bus-row" style={{ marginBottom: 6 }}>
              <span className="route-chip">{r.route || 'Bus'}</span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div className="bus-row-reg">{r.note}</div>
                <div className="bus-row-sub">Checked every 15 s while this screen is open</div>
              </div>
              <button type="button" className="icon-btn" aria-label={`Remove reminder ${r.note}`} onClick={() => { removeReminder(r.id); setReminders(loadReminders()); toast.info('Reminder removed'); }}>
                <XIcon size={13} />
              </button>
            </div>
          ))}
          <p className="hint" style={{ fontSize: 12 }}>Allow notifications to get an alert even when the app is in another tab.</p>
        </div>
      )}

      {/* ---------- stops ---------- */}
      <div className="card">
        <div className="trip-head">
          <h3><BusStopIcon size={16} /> {t('stops', lang)}</h3>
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
                {lang === 'te' && placeTe(s.name) && <div className="bus-row-te">{placeTe(s.name)}</div>}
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
            <button key={`${d.route}-${d.time}`} type="button" className="bus-row dep-row" style={{ marginBottom: 6, width: '100%' }} onClick={() => void openTimeline(d.route, selectedStop.name)}>
              <span className="route-chip">{d.route}</span>
              <div style={{ flex: 1, minWidth: 0, textAlign: 'left' }}>
                <div className="bus-row-reg">{d.to || 'Destination'}</div>
                <div className="bus-row-sub">First at {d.time || '—'} · tap for stops</div>
              </div>
              <div className="bus-row-speed" style={{ color: 'var(--primary)' }}>{d.live ? <span className="badge" style={{ marginRight: 4 }}>LIVE</span> : null}{d.mins} min</div>
            </button>
          ))}
          {timelineErr && <p className="hint error">{timelineErr}</p>}
          {deps.length > 0 && <p className="hint" style={{ fontSize: 12 }}>LIVE = bus reporting GPS · times from the TGSRTC timetable</p>}
        </div>
      )}

      {timeline && (
        <div className="card">
          <div className="trip-head">
            <h3><RouteIcon size={16} /> Route {timeline.route}{timeline.towards ? ` · towards ${timeline.towards}` : ''}</h3>
            <div className="row">
              <button type="button" className="btn ghost small" onClick={() => setTimelineMode((m) => (m === 'list' ? 'strip' : 'list'))}>
                {timelineMode === 'list' ? 'Horizontal' : 'Vertical'}
              </button>
              <button type="button" className="btn ghost small" onClick={() => setTimeline(null)}>Close</button>
            </div>
          </div>
          <p className="hint" style={{ fontSize: 12 }}>From {timeline.stop} · times estimated from the timetable.</p>
          <ol className={`stop-timeline${timelineMode === 'strip' ? ' strip' : ''}`}>
            {timeline.stops.map((s, i) => (
              <li key={`${s.name}-${i}`} className={i === 0 ? 'now' : ''}>
                <span className="tl-dot" aria-hidden="true" />
                <div className="tl-body">
                  <b>{s.name}</b>
                  <span>{s.time} · {s.mins === 0 ? 'now' : `in ${s.mins} min`}</span>
                </div>
              </li>
            ))}
          </ol>
        </div>
      )}

      {alerts.length > 0 && (
        <div className="card">
          <div className="trip-head">
            <h3><AlertIcon size={16} /> Road advisories</h3>
            <span className="badge">Hyderabad</span>
          </div>
          {alerts.slice(0, 3).map((a, i) => (
            <details key={i} className="advisory" open={i === 0}>
              <summary><span className="advisory-dot" /> {a.title}</summary>
              <p>{a.body.slice(0, 300)}{a.body.length > 300 ? '…' : ''}</p>
            </details>
          ))}
        </div>
      )}

      {/* ---------- trains ---------- */}
      <div className="card">
        <div className="trip-head">
          <h3><TrainIcon size={16} /> Trains & long distance</h3>
          <span className="badge">No live feed</span>
        </div>
        <p className="hint">
          Live train data isn’t available from the TGSRTC source this app uses (it covers buses). For MMTS, metro and long-distance trains use the official services below.
        </p>
        <div className="row">
          <a className="btn ghost small" href="https://enquiry.indianrail.gov.in" target="_blank" rel="noreferrer">Train enquiry</a>
          <a className="btn ghost small" href="https://www.irctc.co.in" target="_blank" rel="noreferrer">Book on IRCTC</a>
          <a className="btn ghost small" href="https://www.ltmetro.com" target="_blank" rel="noreferrer">Hyderabad Metro</a>
        </div>
      </div>
    </div>
  );
}
