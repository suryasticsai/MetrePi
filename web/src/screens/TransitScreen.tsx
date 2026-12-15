import { useEffect, useMemo, useState } from 'react';
import { MapView } from '../components/MapView';
import type { MapMarker } from '../components/MapView';
import { BusIcon, BusStopIcon, PinIcon, ClockIcon } from '../components/Icons';
import { BusyButton } from '../components/ui';
import { tgStops, tgDepartures, tgPlan, tgBuses, TGSRC_CENTER, formatMins } from '../lib/tgSrc';
import type { TGStop, TGDeparture, TGLiveBus, TGPlan } from '../lib/tgSrc';
import type { Tab } from '../components/BottomNav';

interface Props { onNavigate?: (t: Tab) => void }

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));

const BUS_SVG = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="3" width="16" height="14" rx="2"/><path d="M4 9h16"/><path d="M8 21h.01M16 21h.01"/><path d="M7 17v2M17 17v2"/></svg>';

function gpsAge(fix?: number): string {
  if (fix == null) return 'live';
  if (fix < 60) return Math.round(fix) + ' sec old';
  return Math.round(fix / 60) + ' min old';
}

function distLabel(m?: number): string {
  if (m == null) return '';
  return m < 1000 ? Math.round(m) + ' m' : (m / 1000).toFixed(1) + ' km';
}

/** Stacked pin: route number pill sitting on top of a bus body. */
function busPinHtml(b: TGLiveBus): string {
  const color = b.route ? '#0b6b3a' : '#475569';
  const label = b.route || 'BUS';
  const stale = b.fix != null && b.fix > 600;
  return `<div class="bus-pin${stale ? ' stale' : ''}">
    <span class="bus-pin-no" style="border-color:${color};color:${color}">${esc(label)}</span>
    <span class="bus-pin-body" style="background:${color}">${BUS_SVG}</span>
  </div>`;
}

function busPopupHtml(b: TGLiveBus): string {
  return `<div class="bus-pop">
    <div class="bus-pop-head"><span class="bus-pop-no">${esc(b.route || 'TGS')}</span><b>${esc(b.route ? 'Route ' + b.route : 'City bus')}</b></div>
    <div class="bus-pop-row"><span>Vehicle</span><b>${esc(b.reg)}</b></div>
    <div class="bus-pop-row"><span>Speed</span><b>${b.speed != null ? Math.round(b.speed) + ' km/h' : 'stopped'}</b></div>
    <div class="bus-pop-row"><span>GPS</span><b>${gpsAge(b.fix)}</b></div>
    ${b.distance != null ? `<div class="bus-pop-row"><span>From map centre</span><b>${distLabel(b.distance)}</b></div>` : ''}
    <a class="bus-pop-link" href="https://maps.reclaim.city/tgsrtc/b/${encodeURIComponent(b.reg)}" target="_blank" rel="noreferrer">Open on TGSRTC map</a>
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

/** TGSRTC transit screen — bus + auto multimodal journey planner for Hyderabad.
 *  Data from reclaim.city TGSRTC map (key-free, read-only). Credit: reclaim.city.
 */
export function TransitScreen({ onNavigate }: Props) {
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [time, setTime] = useState('');
  const [plan, setPlan] = useState<TGPlan | null>(null);
  const [planErr, setPlanErr] = useState('');
  const [planBusy, setPlanBusy] = useState(false);
  const [stops, setStops] = useState<TGStop[]>([]);
  const [stopsErr, setStopsErr] = useState('');
  const [buses, setBuses] = useState<TGLiveBus[]>([]);
  const [busesErr, setBusesErr] = useState('');
  const [busesUpdatedAt, setBusesUpdatedAt] = useState<number | null>(null);
  const [deps, setDeps] = useState<TGDeparture[]>([]);
  const [depErr, setDepErr] = useState('');
  const [selectedStop, setSelectedStop] = useState<TGStop | null>(null);

  // Routes in the current plan get live buses labelled with their route no.
  const planRoutes = useMemo(
    () => Array.from(new Set((plan?.legs || []).filter((l) => l.mode === 'bus' && l.route).map((l) => String(l.route)))),
    [plan],
  );

  // Live buses: poll every 20 s so pins track the buses on the map.
  useEffect(() => {
    let alive = true;
    let timer: number | undefined;
    const load = async () => {
      try {
        const base = await tgBuses({ lat: TGSRC_CENTER.lat, lon: TGSRC_CENTER.lng, radius_m: 25000, limit: 200 });
        let merged = base;
        if (planRoutes.length) {
          const per = await Promise.all(
            planRoutes.map((r) => tgBuses({ route: r, lat: TGSRC_CENTER.lat, lon: TGSRC_CENTER.lng, radius_m: 60000, limit: 50 }).catch(() => [] as TGLiveBus[])),
          );
          const byReg = new Map(base.map((b) => [b.reg, b]));
          per.flat().forEach((b) => byReg.set(b.reg, b)); // route-labelled copies win
          merged = Array.from(byReg.values());
        }
        if (!alive) return;
        setBuses(merged);
        setBusesErr('');
        setBusesUpdatedAt(Date.now());
      } catch (e) {
        if (alive) setBusesErr(e instanceof Error ? e.message : 'Live buses unavailable');
      }
    };
    void load();
    timer = window.setInterval(() => void load(), 20000);
    return () => { alive = false; if (timer) window.clearInterval(timer); };
  }, [planRoutes]);

  // Nearby stops around Hyderabad centre.
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const s = await tgStops(undefined, TGSRC_CENTER.lat, TGSRC_CENTER.lng, 30);
        if (alive) setStops(s);
      } catch (e) {
        if (alive) setStopsErr(e instanceof Error ? e.message : 'Stops unavailable');
      }
    })();
    return () => { alive = false; };
  }, []);

  // Departures for the selected stop.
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

  async function planJourney() {
    if (!from || !to) { setPlanErr('Enter both From and To'); return; }
    setPlanBusy(true); setPlanErr(''); setPlan(null);
    try {
      const p = await tgPlan(from, to, time ? { time } : undefined);
      if (p.totalMins === 0 && p.legs.length === 0) {
        setPlanErr('No TGSRTC bus route found for this journey');
      } else {
        setPlan(p);
        setPlanErr('');
      }
    } catch (e) {
      setPlanErr(e instanceof Error ? e.message : 'Journey planner unavailable');
    } finally { setPlanBusy(false); }
  }

  const stopMarkers: MapMarker[] = stops.map((s) => ({
    lat: s.lat,
    lng: s.lon,
    kind: 'pickup' as const,
    label: s.name,
    html: '<div class="stop-pin">S</div>',
    popupHtml: stopPopupHtml(s),
    size: [26, 26],
    anchor: [13, 13],
  }));

  const busMarkers: MapMarker[] = buses.map((b) => ({
    lat: b.lat,
    lng: b.lon,
    kind: 'driver' as const,
    label: b.reg,
    html: busPinHtml(b),
    popupHtml: busPopupHtml(b),
    size: [56, 44],
    anchor: [28, 38],
  }));

  const allMarkers = [...stopMarkers, ...busMarkers];
  const updatedLabel = busesUpdatedAt ? new Date(busesUpdatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '';

  return (
    <div className="screen">
      <div className="card">
        <div className="trip-head">
          <h2><BusIcon size={18} /> TGSRTC Hyderabad</h2>
          <span className="badge">Buses + Auto</span>
        </div>
        <p className="hint">Plan a bus journey, see live TGSRTC buses & stops, or combine bus + auto for your trip.</p>

        <div className="card" style={{ marginTop: 10, padding: 0 }}>
          <div style={{ padding: 14, borderBottom: '1px solid var(--border)' }}>
            <h3 style={{ margin: '0 0 10px', fontSize: 15 }}>Plan your journey</h3>
            <div className="field-row single" style={{ marginBottom: 8 }}>
              <input
                type="text" value={from} onChange={(e) => setFrom(e.target.value)}
                placeholder="From (e.g. Falaknuma, Secunderabad)" aria-label="From"
              />
              <button type="button" className="btn ghost small" onClick={() => { const t = to; setTo(from); setFrom(t); }}>Swap</button>
            </div>
            <div className="field-row single" style={{ marginBottom: 8 }}>
              <input type="text" value={to} onChange={(e) => setTo(e.target.value)} placeholder="To (e.g. Hitech City, ECIL)" aria-label="To" />
              <button type="button" className="btn icon small" aria-label="Use my location" onClick={() => {
                if (!navigator.geolocation) return;
                navigator.geolocation.getCurrentPosition(
                  (p) => setFrom(`${p.coords.latitude.toFixed(4)},${p.coords.longitude.toFixed(4)}`),
                  () => { /* ignore */ },
                  { timeout: 8000 },
                );
              }}><PinIcon size={14} /></button>
            </div>
            <div className="field-row single" style={{ marginBottom: 8 }}>
              <input type="time" value={time} onChange={(e) => setTime(e.target.value)} placeholder="Departure time" aria-label="Time" />
              <BusyButton className="primary" busy={planBusy} busyLabel="Planning…" onClick={() => void planJourney()}>Plan journey</BusyButton>
              {time && <button type="button" className="btn ghost small" onClick={() => setTime('')}>Clear time</button>}
            </div>
            {planErr && <p className="hint error" role="alert">{planErr}</p>}
          </div>
          {plan && (
            <div style={{ padding: '10px 14px', borderTop: '1px solid var(--border)' }}>
              <h3 style={{ margin: '0 0 8px', fontSize: 15 }}>Journey plan</h3>
              <div className="fare-rows">
                <div><span>Total</span><b style={{ color: 'var(--primary)' }}>{formatMins(plan.totalMins)}</b></div>
                <div><span>Buses</span><b>{plan.buses}</b></div>
                <div><span>From</span><b>{plan.from}</b></div>
                <div><span>To</span><b>{plan.to}</b></div>
              </div>
              <p className="hint" style={{ margin: '6px 0 4px' }}>Legs:</p>
              <div style={{ display: 'grid', gap: 6 }}>
                {plan.legs.map((l, i) => (
                  <div key={i} style={{ display: 'flex', gap: 8, alignItems: 'center', padding: '6px 8px', background: 'var(--bg)', borderRadius: 8, border: '1px solid var(--border)' }}>
                    <span className={`leg-tag ${l.mode}`}>{l.mode === 'walk' ? 'WALK' : 'BUS'}</span>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontWeight: 700, fontSize: 13 }}>{l.from} → {l.to}</div>
                      <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                        {l.route ? `Route ${l.route} · ` : ''}{formatMins(l.mins)}{l.depart ? ` · ${l.depart}` : ''}{l.arrive ? ` → ${l.arrive}` : ''}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
              <p className="hint" style={{ marginTop: 8 }}>
                Last mile? Book an auto from <b>Ride</b> or request a driver from <b>Scan</b> at your drop point.
              </p>
              {onNavigate && (
                <div className="row" style={{ marginTop: 6 }}>
                  <button type="button" className="btn ghost small" onClick={() => onNavigate('ride')}>Book an auto</button>
                  <button type="button" className="btn ghost small" onClick={() => onNavigate('scan')}>Scan at drop</button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      <div className="card">
        <div className="trip-head">
          <h3><BusStopIcon size={16} /> Bus stops near you</h3>
        </div>
        <p className="hint">Tap a stop to see departing buses.</p>
        {stopsErr && <p className="hint error" role="alert">{stopsErr}</p>}
        <div style={{ display: 'grid', gap: 6, maxHeight: 260, overflowY: 'auto', paddingRight: 4 }}>
          {stops.length === 0 ? (stopsErr ? null : <p className="hint">No stops nearby.</p>) : stops.map((s) => (
            <div key={s.id} style={{ display: 'flex', gap: 8, alignItems: 'center', padding: '8px 10px', background: 'var(--bg)', borderRadius: 10, border: '1px solid var(--border)', cursor: 'pointer' }}
              onClick={() => { setSelectedStop(s); }}>
              <div className="stop-pin" style={{ flexShrink: 0 }}>S</div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 700, fontSize: 13, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{s.name}</div>
                <div style={{ fontSize: 12, color: 'var(--muted)' }}>{s.routes.length ? s.routes.slice(0, 6).join(', ') : 'routes loading…'}</div>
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
            <div key={`${d.route}-${d.time}`} style={{ display: 'flex', gap: 8, alignItems: 'center', padding: '8px 10px', background: 'var(--bg)', borderRadius: 10, border: '1px solid var(--border)', marginBottom: 6 }}>
              <span className="route-chip">{d.route}</span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 700, fontSize: 13 }}>{d.to || 'Destination'}</div>
                <div style={{ fontSize: 12, color: 'var(--muted)' }}>First at {d.time || '—'}</div>
              </div>
              <div style={{ fontWeight: 800, color: 'var(--primary)', minWidth: 50, textAlign: 'right' }}>{d.live ? <span className="badge" style={{ marginRight: 4 }}>LIVE</span> : null}{d.mins} min</div>
            </div>
          ))}
          {deps.length > 0 && (
            <p className="hint" style={{ marginTop: 6, fontSize: 12 }}>LIVE = bus reporting GPS · times are from the TGSRTC timetable</p>
          )}
        </div>
      )}

      <div className="card">
        <div className="trip-head">
          <h3><BusIcon size={16} /> Live TGSRTC buses</h3>
          <span className="badge">{buses.length} tracked</span>
        </div>
        {busesErr && <p className="hint error">{busesErr}</p>}
        {buses.length === 0 && !busesErr && <p className="hint">Loading live buses…</p>}
        {busesUpdatedAt && (
          <p className="hint" style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
            <span className="live-dot" /> Live · updated {updatedLabel} · refreshes every 20 s
          </p>
        )}
        {planRoutes.length > 0 && (
          <p className="hint" style={{ fontSize: 12 }}>Route {planRoutes.join(', ')} buses are highlighted on the map with their route number.</p>
        )}
        <div style={{ display: 'grid', gap: 6, maxHeight: 220, overflowY: 'auto', paddingRight: 4 }}>
          {buses.slice(0, 30).map((b) => (
            <div key={b.reg} style={{ display: 'flex', gap: 8, alignItems: 'center', padding: '8px 10px', background: 'var(--bg)', borderRadius: 10, border: '1px solid var(--border)' }}>
              <span className="route-chip" style={b.route ? undefined : { background: '#475569' }}>{b.route || 'BUS'}</span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 700, fontSize: 13, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{b.reg}</div>
                <div style={{ fontSize: 12, color: 'var(--muted)' }}>{b.fix != null && b.fix > 600 ? 'GPS ' + gpsAge(b.fix) : 'Live GPS'}{b.distance != null ? ' · ' + distLabel(b.distance) : ''}</div>
              </div>
              <div style={{ fontSize: 12, color: 'var(--muted)' }}>{b.speed != null ? Math.round(b.speed) + ' km/h' : 'stopped'}</div>
            </div>
          ))}
        </div>
      </div>

      <div className="card">
        <div className="trip-head">
          <h3><BusIcon size={16} /> Live map</h3>
          <span className="badge">Hyderabad</span>
        </div>
        <MapView
          controls
          autoFit={false}
          center={TGSRC_CENTER}
          markers={allMarkers}
          height={360}
          zoom={12}
        />
        <p className="hint" style={{ fontSize: 12 }}>
          Bus pins show the route number on top of the bus when known. Tap any bus or stop pin for details. Positions refresh every 20 seconds.
        </p>
      </div>
    </div>
  );
}
