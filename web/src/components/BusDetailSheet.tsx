import { useEffect, useState } from 'react';
import { ClearInput } from './ui';
import { BusIcon, ClockIcon, PinIcon } from './Icons';
import { toast, haptic } from '../lib/toast';
import { distanceM, distLabel } from '../lib/busMap';
import { tgStops, tgRoute } from '../lib/tgSrc';
import type { TGStop, TGLiveBus } from '../lib/tgSrc';
import { addRoutes, suggestRoutes } from '../lib/routeCatalog';
import { getUser } from '../lib/api';
import {
  BUS_TYPE_META, OCCUPANCY_META, busTypeOf, crowdRouteOf, occupancyBreakdown, occupancyLast,
  occupancyOf, shareVote, suggestRoute, voteBusType, voteOccupancy,
} from '../lib/crowd';
import type { BusType, CrowdMap, Occupancy } from '../lib/crowd';

interface Props {
  bus: TGLiveBus | null;
  crowd: CrowdMap;
  onCrowd: (m: CrowdMap) => void;
  userPos: { lat: number; lng: number } | null;
  onClose: () => void;
  onIsolate?: (reg: string) => void;
  onRemind?: (bus: TGLiveBus, radiusM: number) => void;
  onFollow?: (bus: TGLiveBus) => void;
  isolated?: boolean;
}

const minsAgo = (ts?: number) => {
  if (!ts) return 'never';
  const m = Math.round((Date.now() - ts) / 60000);
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : `${(m / 60).toFixed(1)} h ago`;
};

/** The editable bus tile, shared by the Home and Transit maps. */
export function BusDetailSheet({ bus, crowd, onCrowd, userPos, onClose, onIsolate, onRemind, onFollow, isolated }: Props) {
  const [routeDraft, setRouteDraft] = useState('');
  const [routeSug, setRouteSug] = useState<string[]>([]);
  const [editing, setEditing] = useState(false);
  const [nearStops, setNearStops] = useState<TGStop[]>([]);
  const [routeInfo, setRouteInfo] = useState<{ first: string; last: string; towards: string } | null>(null);

  const reg = bus?.reg || '';
  const route = bus ? bus.route || crowdRouteOf(bus.reg, crowd) || '' : '';
  const role = getUser()?.role === 'driver' ? 'driver' : 'passenger';

  // reset the editor when another bus is opened
  useEffect(() => {
    setRouteDraft(route);
    setEditing(!route);
    setRouteSug([]);
    setRouteInfo(null);
    if (!bus) return;
    let alive = true;
    tgStops(undefined, bus.lat, bus.lon, 3)
      .then((list) => { if (alive) setNearStops(list); })
      .catch(() => { /* offline */ });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reg]);

  // first/last stop of the route, when we know the route
  useEffect(() => {
    if (!route) { setRouteInfo(null); return; }
    let alive = true;
    tgRoute(route)
      .then((d: any) => {
        const dir = (d?.directions || [])[0];
        const stops = dir?.stops || [];
        if (!alive || !stops.length) return;
        setRouteInfo({ first: String(stops[0].name), last: String(stops[stops.length - 1].name), towards: String(dir.towards || '') });
      })
      .catch(() => { /* unknown route */ });
    return () => { alive = false; };
  }, [route]);

  if (!bus) return null;

  const occ = occupancyOf(bus.reg, crowd, { lat: bus.lat, lon: bus.lon });
  const occMeta = OCCUPANCY_META[occ];
  const bd = occupancyBreakdown(bus.reg, crowd, { lat: bus.lat, lon: bus.lon });
  const last = occupancyLast(bus.reg, crowd);
  const type = busTypeOf(bus.reg, crowd);
  const nearest = nearStops[0];
  const nearestFromMe = nearest && userPos ? distanceM({ lat: userPos.lat, lon: userPos.lng }, { lat: nearest.lat, lon: nearest.lon }) : undefined;

  function saveRoute() {
    const r = routeDraft.trim().toUpperCase();
    if (!r) { toast.error('Enter a bus number'); return; }
    addRoutes([r]);
    onCrowd(suggestRoute(bus!.reg, r, { lat: bus!.lat, lon: bus!.lon }, role));
    void shareVote(bus!.reg, { lat: bus!.lat, lon: bus!.lon }).then((ok) =>
      ok ? toast.success('Bus number shared', r) : toast.info('Saved on this device', 'It will be shared when the backend is reachable.'));
    setEditing(false);
    setRouteSug([]);
    haptic();
  }

  function chooseOcc(o: Occupancy) {
    onCrowd(voteOccupancy(bus!.reg, o, { pos: { lat: bus!.lat, lon: bus!.lon }, role }));
    void shareVote(bus!.reg, { lat: bus!.lat, lon: bus!.lon }).then((ok) =>
      ok ? toast.success('Shared with everyone', OCCUPANCY_META[o].label) : toast.info('Saved on this device', 'It will be shared when the backend is reachable.'));
    haptic();
  }

  function chooseType(t: BusType) {
    onCrowd(voteBusType(bus!.reg, t, { pos: { lat: bus!.lat, lon: bus!.lon }, role }));
    void shareVote(bus!.reg, { lat: bus!.lat, lon: bus!.lon }).then((ok) =>
      ok ? toast.success('Bus type shared', BUS_TYPE_META[t].label) : toast.info('Saved on this device', 'It will be shared when the backend is reachable.'));
    haptic();
  }

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet bus-sheet" role="dialog" aria-label="Bus details" onClick={(e) => e.stopPropagation()}>
        <div className="bus-sheet-head">
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="bus-sheet-title">
              <span className="bus-sheet-kicker">Bus No.</span>
              {route ? <b>{route}</b> : <b className="muted">Not added yet</b>}
              {!editing && <button type="button" className="btn ghost small" onClick={() => { setEditing(true); setRouteDraft(route); setRouteSug(suggestRoutes(route)); }}>{route ? 'Edit' : 'Add'}</button>}
            </div>
            {editing && (
              <div className="route-input-wrap" style={{ marginTop: 6 }}>
                <ClearInput
                  value={routeDraft}
                  onChange={(v) => { setRouteDraft(v); setRouteSug(suggestRoutes(v)); }}
                  onKeyDown={(e) => { if (e.key === 'Enter') saveRoute(); if (e.key === 'Escape') setEditing(false); }}
                  placeholder="Type 8 to see 8, 8A, 8B…"
                  aria-label="Bus number"
                />
                {routeSug.length > 0 && (
                  <ul className="route-sug" role="listbox" aria-label="Bus number suggestions">
                    {routeSug.map((r) => (
                      <li key={r}>
                        <button type="button" role="option" aria-selected={false} onClick={() => { setRouteDraft(r); setRouteSug([]); }}>
                          <span className="route-chip" style={{ minWidth: 28 }}>{r}</span>
                          <span>Use {r}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                <button type="button" className="btn primary small" onClick={saveRoute}>Save</button>
              </div>
            )}
            <p className="hint" style={{ margin: '4px 0 0', fontSize: 11 }}>
              {route ? 'Route number from the TGSRTC feed or passengers.' : 'Not in the feed? Add it so other passengers see it too.'}
            </p>
          </div>
          <button type="button" className="icon-btn" aria-label="Close bus details" onClick={onClose}><BusIcon size={16} /></button>
        </div>

        <div className="bus-sheet-rows">
          <div className="bus-sheet-row"><span>Vehicle</span><b><span className="bus-plate">{bus.reg}</span></b></div>

          <div className="bus-sheet-row">
            <span>Route</span>
            <b>{routeInfo ? `${routeInfo.first} – ${routeInfo.last}` : route ? `Route ${route}` : 'Add a bus number to see the route'}</b>
          </div>
          {routeInfo?.towards && <div className="bus-sheet-row"><span>Towards</span><b>{routeInfo.towards}</b></div>}

          <div className="bus-sheet-row">
            <span>Type</span>
            <span className="occ-btns" style={{ margin: 0 }}>
              {(Object.keys(BUS_TYPE_META) as BusType[]).map((t) => (
                <button key={t} type="button" className={`occ-btn${type === t ? ' on' : ''}`} style={type === t ? { borderColor: BUS_TYPE_META[t].color } : undefined} onClick={() => chooseType(t)}>
                  <i className="occ-dot" style={{ background: BUS_TYPE_META[t].color }} /> {BUS_TYPE_META[t].label}
                </button>
              ))}
            </span>
          </div>

          <div className="bus-sheet-row">
            <span>Current location</span>
            <b>
              {nearest ? (
                <>{nearest.name}{nearestFromMe != null ? ` · ${distLabel(nearestFromMe)} from you` : ''}</>
              ) : (
                <>{bus.lat.toFixed(4)}, {bus.lon.toFixed(4)}</>
              )}
            </b>
          </div>

          <div className="bus-sheet-row">
            <span>Capacity</span>
            <span>
              <span className="occ-inline" style={{ color: occMeta.color, fontWeight: 800 }}>
                <i className="occ-dot" style={{ background: occMeta.color }} /> {occ === 'none' ? 'No recent report' : occMeta.label}
              </span>
              <span className="hint" style={{ display: 'block', fontSize: 11 }}>
                last update {minsAgo(last.at)} · {last.votes} vote{last.votes === 1 ? '' : 's'}
                {bd.total >= 2 ? ` · ${bd.confidence}% agree` : ''}
              </span>
            </span>
          </div>

          <div className="bus-sheet-row">
            <span>GPS &amp; speed</span>
            <b>{bus.fix != null ? (bus.fix < 60 ? Math.round(bus.fix) + 's old' : Math.round(bus.fix / 60) + ' min old') : 'live'} · {bus.speed != null ? Math.round(bus.speed) + ' km/h' : 'stopped'}</b>
          </div>
        </div>

        <div className="occ-btns">
          {(['seats', 'busy', 'full'] as Occupancy[]).map((o) => (
            <button key={o} type="button" className={`occ-btn${o}${occ === o ? ' on' : ''}`} onClick={() => chooseOcc(o)}>
              <i className="occ-dot" style={{ background: OCCUPANCY_META[o].color }} /> {OCCUPANCY_META[o].short}
            </button>
          ))}
        </div>
        {bd.total >= 2 && (
          <div className="conf">
            <div className="conf-head"><span>{bd.total} reports · {bd.confidence}% agree{bd.percentile != null ? ` · top ${Math.max(1, 100 - bd.percentile)}%` : ''}</span><b>{OCCUPANCY_META[(bd.leader as Occupancy) || 'none'].short}</b></div>
            <div className="conf-bar"><i style={{ width: `${bd.confidence}%`, background: OCCUPANCY_META[(bd.leader as Occupancy) || 'none'].color }} /></div>
          </div>
        )}

        <div className="row" style={{ marginTop: 4 }}>
          <a className="btn ghost small" href={`https://maps.reclaim.city/tgsrtc/b/${encodeURIComponent(bus.reg)}`} target="_blank" rel="noreferrer"><PinIcon size={13} /> Open in Map</a>
          {onFollow && <button type="button" className="btn primary small" onClick={() => onFollow(bus)}>Follow this bus</button>}
          {onIsolate && <button type="button" className="btn ghost small" onClick={() => { onIsolate(bus.reg); onClose(); }}>{isolated ? 'Show all buses' : 'Only this bus'}</button>}
          {onRemind && <button type="button" className="btn ghost small" onClick={() => onRemind(bus, 1000)}><ClockIcon size={13} /> Remind 1 km</button>}
        </div>
        <p className="hint" style={{ fontSize: 11, margin: 0 }}>
          Driver accounts count 2.5×. Capacity reports expire after 2 h or when the bus moves 800 m.
        </p>
      </div>
    </div>
  );
}
