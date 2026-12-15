// @ts-nocheck
import { useEffect, useState } from 'react';
import { MapView } from '../components/MapView';
import { BusIcon, BusStopIcon, PinIcon, ClockIcon } from '../components/Icons';
import { BusyButton } from '../components/ui';
import { tgStops, tgDepartures, tgPlan, tgBuses, TGSRC_CENTER, formatMins, serviceColor, serviceIcon } from '../lib/tgSrc';
import type { TGStop, TGDeparture, TGLiveBus } from '../lib/tgSrc';
import type { Tab } from '../components/BottomNav';

interface Props { onNavigate?: (t: Tab) => void }

/** TGSRTC transit screen — bus + auto multimodal journey planner for Hyderabad.
 *  Data from reclaim.city TGSRTC map (key-free, read-only). Credit: reclaim.city.
 */
export function TransitScreen({ onNavigate }: Props) {
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [time, setTime] = useState('');
  const [plan, setPlan] = useState<any>(null);
  const [planErr, setPlanErr] = useState('');
  const [planBusy, setPlanBusy] = useState(false);
  const [stops, setStops] = useState<TGStop[]>([]);
  const [stopsErr, setStopsErr] = useState('');
  const [buses, setBuses] = useState<TGLiveBus[]>([]);
  const [busesErr, setBusesErr] = useState('');
  const [busesBusy, setBusesBusy] = useState(false);
  const [deps, setDeps] = useState<TGDeparture[]>([]);
  const [depErr, setDepErr] = useState('');
  const [selectedStop, setSelectedStop] = useState<TGStop | null>(null);

  // Load live TGSRTC buses on mount (Hyderabad area)
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const b = await tgBuses({ lat: TGSRC_CENTER.lat, lon: TGSRC_CENTER.lng, radius_m: 25000, limit: 200 });
        if (alive) setBuses(b);
      } catch (e) {
        if (alive) setBusesErr(e instanceof Error ? e.message : 'Live buses unavailable');
      }
    })();
    return () => { alive = false; };
  }, []);

  // Load nearby stops on mount (Hyderabad center)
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

  // Load departures when a stop is selected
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

  const busRows = buses.map((b) => ({
    key: b.reg,
    reg: b.reg,
    type: b.type || 'Bus',
    route: b.route || '—',
    status: b.status || '—',
    speed: b.speed ? Math.round(b.speed) + ' km/h' : '—',
  }));

  const stopMarkers = stops.map((s) => ({
    lat: s.lat,
    lng: s.lon,
    kind: 'pickup' as const,
    label: s.name,
    html: '<div style="width:26px;height:26px;border-radius:50%;background:#fff;color:#0b6b3a;display:flex;align-items:center;justify-content:center;font-size:11px;font-weight:800;border:2px solid #0b6b3a;box-shadow:0 2px 6px rgba(0,0,0,.3)">S</div>',
  }));

  const busMarkers = buses.map((b) => ({
    lat: b.lat,
    lng: b.lon,
    kind: 'driver' as const,
    label: `${b.reg} · ${b.type || 'Bus'} · ${b.status || ''}`,
    html: `<div style="width:30px;height:30px;border-radius:50%;background:${serviceColor(b.type)};color:#fff;display:flex;align-items:center;justify-content:center;font-size:15px;border:2px solid #fff;box-shadow:0 2px 8px rgba(0,0,0,.35)">${serviceIcon(b.type)}</div>`,
  }));

  const allMarkers = [...busMarkers, ...stopMarkers];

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
                placeholder="From (e.g. Charminar, Secunderabad)" aria-label="From"
              />
              <button type="button" className="btn ghost small" onClick={() => { const t = to; setTo(from); setFrom(t); }}><BusIcon size={14} /> Swap</button>
            </div>
            <div className="field-row single" style={{ marginBottom: 8 }}>
              <input type="text" value={to} onChange={(e) => setTo(e.target.value)} placeholder="To (e.g. Hitech City, Gachibowli)" aria-label="To" />
              <button type="button" className="btn icon small" onClick={() => {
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
              <BusyButton className="primary" busy={planBusy} busyLabel="Planning…" onClick={planJourney}>Plan journey</BusyButton>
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
                {plan.legs.map((l: any, i: number) => (
                  <div key={i} style={{ display: 'flex', gap: 8, alignItems: 'center', padding: '6px 8px', background: 'var(--bg)', borderRadius: 8, border: '1px solid var(--border)' }}>
                    <span style={{ width: 24, textAlign: 'center', fontWeight: 800, color: 'var(--primary)', fontSize: 11 }}>{l.mode === 'walk' ? 'WALK' : 'BUS'}</span>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontWeight: 700, fontSize: 13 }}>{l.from} → {l.to}</div>
                      <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                        {l.route ? `Route ${l.route} · ` : ''}{formatMins(l.mins)}{l.depart ? ` · ${l.depart}` : ''}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
              <p className="hint" style={{ marginTop: 8 }}>
                Want the last mile? Tap <b>Scan</b> to request a driver from your drop point, or book an auto from <b>Ride</b>.
              </p>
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
          {stops.length === 0 ? (stopsErr ? null : <p className="hint">No stops nearby.</p>) : stops.map((s) => (            <div key={s.id} style={{ display: 'flex', gap: 8, alignItems: 'center', padding: '8px 10px', background: 'var(--bg)', borderRadius: 10, border: '1px solid var(--border)', cursor: 'pointer' }}
              onClick={() => { setSelectedStop(s); setPlanErr(''); }}>
              <div style={{ width: 30, height: 30, borderRadius: '50%', background: '#0b6b3a', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 11, fontWeight: 800, flexShrink: 0 }}>S</div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 700, fontSize: 13, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{s.name}</div>
                <div style={{ fontSize: 12, color: 'var(--muted)' }}>{s.routes.length ? s.routes.join(', ') : 'routes loading…'}</div>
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
              <div style={{ width: 28, height: 28, borderRadius: '50%', background: serviceColor(d.route), color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 13, flexShrink: 0 }}>{d.route.charAt(0)}</div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 700, fontSize: 13 }}>{d.route}</div>
                <div style={{ fontSize: 12, color: 'var(--muted)' }}>{d.to || 'Destination'}</div>
              </div>
              <div style={{ fontWeight: 800, color: 'var(--primary)', minWidth: 50, textAlign: 'right' }}>{d.live ? <span className="badge" style={{ marginRight: 4 }}>LIVE</span> : null}{d.mins} min</div>
            </div>
          ))}
          {deps.length > 0 && (
            <p className="hint" style={{ marginTop: 6, fontSize: 12 }}>LIVE = bus reporting GPS · tap a route to see it on the TGSRTC map</p>
          )}
        </div>
      )}

      <div className="card">
        <div className="trip-head">
          <h3><BusIcon size={16} /> Live TGSRTC buses</h3>
          <span className="badge">{buses.length} live</span>
        </div>
        {busesErr && <p className="hint error">{busesErr}</p>}
        {buses.length === 0 && !busesErr && <p className="hint">Loading live buses…</p>}
        <div style={{ display: 'grid', gap: 6, maxHeight: 200, overflowY: 'auto', paddingRight: 4 }}>
          {busRows.map((b) => (
            <div key={b.key} style={{ display: 'flex', gap: 8, alignItems: 'center', padding: '8px 10px', background: 'var(--bg)', borderRadius: 10, border: '1px solid var(--border)' }}>
              <div style={{ width: 28, height: 28, borderRadius: '50%', background: serviceColor(b.type), color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 13, flexShrink: 0 }}>{serviceIcon(b.type)}</div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 700, fontSize: 13, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{b.reg}</div>
                <div style={{ fontSize: 12, color: 'var(--muted)' }}>{b.type} · Route {b.route}</div>
              </div>
              <div style={{ fontSize: 12, color: 'var(--muted)' }}>{b.speed}</div>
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
          center={TGSRC_CENTER}
          markers={allMarkers}
          height={340}
          zoom={12}
        />
        <p className="hint">Blue pins = live TGSRTC buses · Green pins = bus stops · Tap a stop card above to see departures.</p>
      </div>
    </div>
  );
}
