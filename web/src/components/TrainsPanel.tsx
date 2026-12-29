import { useEffect, useMemo, useState } from 'react';
import { MapView } from '../components/MapView';
import type { MapMarker } from '../components/MapView';
import { ClearInput, BusyButton } from './ui';
import { TrainIcon, ClockIcon, RefreshIcon, PinIcon } from './Icons';
import { toast, haptic } from '../lib/toast';
import {
  isRailConfigured, getLiveTrain, getStationBoard, searchStations, trainPosition,
} from '../lib/railRadar';
import type { RRLiveTrain, RRBoard, RRStation } from '../lib/railRadar';

const TRAIN_SVG = `<span class="train-pin"><svg width="14" height="24" viewBox="0 0 14 24" fill="none" aria-hidden="true">
  <rect x="1.5" y="1" width="11" height="21" rx="4" fill="currentColor"/>
  <rect x="3.5" y="3" width="7" height="4" rx="1.5" fill="#fff" fill-opacity=".85"/>
  <path d="M3.5 10h7M3.5 13h7M3.5 16h7" stroke="#fff" stroke-opacity=".45" stroke-width="1"/>
</svg></span>`;

const delay = (m?: number) => {
  if (m == null) return 'on time';
  if (m === 0) return 'on time';
  return m > 0 ? `${m} min late` : `${-m} min early`;
};

/** Live Indian Railways layer: train tracking, station boards, route geometry. */
export function TrainsPanel() {
  const [trainNo, setTrainNo] = useState('12919');
  const [station, setStation] = useState('SC');
  const [live, setLive] = useState<RRLiveTrain | null>(null);
  const [board, setBoard] = useState<RRBoard | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState<'train' | 'board' | null>(null);
  const [stationHits, setStationHits] = useState<RRStation[]>([]);
  const [showBoard, setShowBoard] = useState(false);

  const loadTrain = async () => {
    if (!trainNo.trim()) return;
    setBusy('train'); setErr('');
    try { setLive(await getLiveTrain(trainNo, { geometry: true })); haptic(); }
    catch (e) { setErr(e instanceof Error ? e.message : 'Could not load train'); toast.error('Live train failed', e instanceof Error ? e.message : undefined); }
    finally { setBusy(null); }
  };

  const loadBoard = async () => {
    if (!station.trim()) return;
    setBusy('board'); setErr('');
    try { setBoard(await getStationBoard(station, 4)); haptic(); }
    catch (e) { setErr(e instanceof Error ? e.message : 'Could not load station board'); toast.error('Station board failed', e instanceof Error ? e.message : undefined); }
    finally { setBusy(null); }
  };

  useEffect(() => {
    if (!isRailConfigured()) return;
    void loadTrain();
    void loadBoard();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!isRailConfigured() || station.length < 2) { setStationHits([]); return; }
    let alive = true;
    searchStations(station).then((list) => { if (alive) setStationHits((list || []).slice(0, 6)); }).catch(() => {});
    return () => { alive = false; };
  }, [station]);

  const pos = live ? trainPosition(live) : null;
  const coords = live?.geometry?.coordinates || [];
  const geometry: number[][] | undefined = coords.length > 1
    ? coords.map((c) => [Number(c[1]), Number(c[0])])
    : undefined;

  const markers: MapMarker[] = useMemo(() => {
    const out: MapMarker[] = [];
    if (live?.train?.source?.lat && live.train.source.lng) {
      out.push({
        id: 'rr-src', lat: live.train.source.lat, lng: live.train.source.lng,
        kind: 'pickup', label: live.train.source.name,
        html: '<span class="stop-pin-icon"><b>A</b></span>',
      });
    }
    if (live?.train?.destination?.lat && live.train.destination.lng) {
      out.push({
        id: 'rr-dst', lat: live.train.destination.lat, lng: live.train.destination.lng,
        kind: 'drop', label: live.train.destination.name,
        html: '<span class="stop-pin-icon"><b>B</b></span>',
      });
    }
    if (pos) {
      out.push({
        id: 'rr-train', lat: pos.lat, lng: pos.lng, kind: 'driver',
        label: `${live?.trainNumber} ${live?.trainName || ''}`,
        html: TRAIN_SVG,
        size: [24, 30] as [number, number],
        anchor: [12, 26] as [number, number],
      });
    }
    return out;
  }, [live, pos]);

  if (!isRailConfigured()) {
    return (
      <div className="card">
        <div className="trip-head"><h3><TrainIcon size={16} /> Live trains</h3></div>
        <p className="hint error">RailRadar key is not configured in this deployment.</p>
      </div>
    );
  }

  return (
    <>
      <div className="card">
        <div className="trip-head">
          <h3><TrainIcon size={16} /> Live trains · RailRadar</h3>
          <span className="badge">Live</span>
        </div>
        <p className="hint">Live Indian Railways running status, delay and track geometry. Data from RailRadar (independent, not IRCTC).</p>

        <div className="field-row single" style={{ marginBottom: 6 }}>
          <ClearInput value={trainNo} onChange={setTrainNo} onKeyDown={(e) => { if (e.key === 'Enter') void loadTrain(); }} placeholder="Train no. (e.g. 12919)" aria-label="Train number" />
          <BusyButton className="primary small" busy={busy === 'train'} busyLabel="Loading…" onClick={() => void loadTrain()}>Track</BusyButton>
        </div>
        <div className="field-row single">
          <ClearInput value={station} onChange={setStation} onKeyDown={(e) => { if (e.key === 'Enter') void loadBoard(); }} placeholder="Station code (e.g. SC, HYB)" aria-label="Station code" />
          <button type="button" className="btn ghost small" onClick={() => void loadBoard()} disabled={busy === 'board'}><RefreshIcon size={13} /> Board</button>
        </div>
        {stationHits.length > 0 && (
          <div className="chip-row">
            {stationHits.map((s) => (
              <button key={s.code} type="button" className="chip" onClick={() => { setStation(s.code); setShowBoard(true); void getStationBoard(s.code, 4).then(setBoard).catch(() => {}); }}>
                {s.code} · {s.name}
              </button>
            ))}
          </div>
        )}
        {err && <p className="hint error" role="alert">{err}</p>}
      </div>

      {live && (
        <div className="card">
          <div className="trip-head">
            <h3><TrainIcon size={16} /> {live.trainNumber} · {live.trainName}</h3>
            <span className="badge">{delay(live.delayMinutes)}</span>
          </div>
          <div className="bus-sheet-rows">
            <div className="bus-sheet-row"><span>Status</span><b>{live.status || 'unknown'}{live.isLive ? ' · live GPS' : ''}</b></div>
            <div className="bus-sheet-row"><span>Current location</span><b>{live.currentLocation?.stationName || '—'}{live.currentLocation?.speedKmh != null ? ` · ${Math.round(live.currentLocation.speedKmh)} km/h` : ''}</b></div>
            <div className="bus-sheet-row"><span>Previous / next halt</span><b>{live.previousHalt?.stationName || '—'} → {live.nextHalt?.stationName || '—'}</b></div>
            <div className="bus-sheet-row"><span>Route</span><b>{live.train?.source?.name || '—'} → {live.train?.destination?.name || '—'}</b></div>
            <div className="bus-sheet-row"><span>Updated</span><b>{live.lastUpdatedAt ? new Date(live.lastUpdatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '—'}</b></div>
          </div>

          <MapView
            controls
            center={pos ?? live.train?.source?.lat ? { lat: pos?.lat ?? live.train!.source!.lat!, lng: pos?.lng ?? live.train!.source!.lng! } : { lat: 17.385, lng: 78.4867 }}
            zoom={geometry ? 9 : 12}
            theme="warm"
            markers={markers}
            route={geometry}
            height={280}
          />
          <div className="row" style={{ marginTop: 6 }}>
            <button type="button" className="btn ghost small" onClick={() => void loadTrain()}><RefreshIcon size={12} /> Refresh train</button>
            <button type="button" className="btn ghost small" onClick={() => setShowBoard((v) => !v)}><ClockIcon size={12} /> {showBoard ? 'Hide station board' : 'Show station board'}</button>
            {pos && <a className="btn ghost small" href={`https://www.openstreetmap.org/?mlat=${pos.lat.toFixed(5)}&mlon=${pos.lng.toFixed(5)}#map=12/${pos.lat.toFixed(5)}/${pos.lng.toFixed(5)}`} target="_blank" rel="noreferrer"><PinIcon size={12} /> Open in Map</a>}
          </div>
        </div>
      )}

      {showBoard && board && (
        <div className="card">
          <div className="trip-head">
            <h3><ClockIcon size={16} /> {board.station.code} · {board.station.name}</h3>
            <span className="badge">{board.trains.length} trains</span>
          </div>
          {board.trains.length === 0 && <p className="hint">No trains in the next few hours.</p>}
          <div className="bus-list" style={{ maxHeight: 280 }}>
            {board.trains.map((t, i) => (
              <button key={`${t.train.number}-${i}`} type="button" className="bus-row" style={{ width: '100%', textAlign: 'left', cursor: 'pointer' }}
                onClick={() => { setTrainNo(t.train.number); void loadTrain(); }}>
                <span className="route-chip" style={{ background: '#0969da' }}>{t.train.number}</span>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="bus-row-reg">{t.train.name}</div>
                  <div className="bus-row-sub">{t.stop.arrival || '—'} → {t.stop.departure || '—'} · platform {t.stop.platform || '—'}</div>
                </div>
                <div className="bus-row-speed" style={{ color: (t.live.delayMinutes || 0) > 0 ? '#cf222e' : '#16a34a' }}>{delay(t.live.delayMinutes)}</div>
              </button>
            ))}
          </div>
        </div>
      )}
    </>
  );
}
