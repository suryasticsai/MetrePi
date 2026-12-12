import { useCallback, useEffect, useState } from 'react';
import { api, getToken, getUser, isConfigured, type BackendRideRecord } from '../lib/api';
import { backendRideToTrip } from '../lib/backendSync';
import { buildInvite } from '../lib/qr';
import { money } from '../lib/fare';
import { formatTime } from '../lib/chat';
import { DEFAULT_FARE_CONFIG } from '../lib/constants';
import { BusyButton, RefreshButton } from '../components/ui';
import { FareBreakdownView } from '../components/FareBreakdown';
import { calculateFare } from '../lib/fare';
import { pushNotification } from '../lib/notifications';
import { MapIcon, UserIcon } from '../components/Icons';
import type { TripInvite } from '../lib/types';
import type { Tab } from '../components/BottomNav';

interface Props {
  onJoin: (invite: TripInvite) => void;
  onNavigate: (t: Tab) => void;
}

function statusLabel(s?: string) {
  const t = String(s || 'PENDING').toUpperCase();
  if (t === 'PENDING') return 'Waiting for driver';
  if (t === 'AGREED') return 'Fare agreed';
  if (t === 'IN_PROGRESS') return 'Trip live';
  if (t === 'COMPLETED') return 'Completed';
  if (t === 'REJECTED') return 'Rejected';
  return t;
}

/** My rides (backend) + open passenger requests for approved drivers. */
export function RequestsScreen({ onJoin, onNavigate }: Props) {
  const [mine, setMine] = useState<BackendRideRecord[]>([]);
  const [open, setOpen] = useState<BackendRideRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [myDriverId, setMyDriverId] = useState('');
  const user = getUser();

  const load = useCallback(async (isRefresh = false) => {
    if (!isConfigured()) { setLoading(false); return; }
    if (isRefresh) setRefreshing(true); else setLoading(true);
    setError('');
    try {
      const my = await api.listRides().catch(() => [] as BackendRideRecord[]);
      setMine(my.slice().sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0)));
    } catch { /* keep previous list */ }
    try {
      const o = await api.listOpenRides();
      setOpen(o);
    } catch { setOpen([]); }
    if (getToken()) {
      try { const me = await api.me(); if (me.driver?.id) setMyDriverId(me.driver.id); } catch { /* passenger-only */ }
    }
    setLoading(false);
    setRefreshing(false);
  }, []);

  useEffect(() => { void load(); }, [load]);

  function joinOpen(r: BackendRideRecord) {
    const trip = backendRideToTrip(r, [], null, DEFAULT_FARE_CONFIG);
    onJoin(buildInvite(trip));
  }

  const [expandedId, setExpandedId] = useState('');
  const [detail, setDetail] = useState<{ ride: BackendRideRecord; offers: Array<Record<string, unknown>>; driver?: import('../lib/api').DriverRecord } | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  async function toggleDetail(r: BackendRideRecord) {
    if (expandedId === r.id) { setExpandedId(''); setDetail(null); return; }
    setExpandedId(r.id);
    setDetail(null);
    setDetailLoading(true);
    try {
      const d = await api.getRide(r.id, r.qrToken);
      setDetail({ ride: d.ride, offers: (d.offers || []) as Array<Record<string, unknown>>, driver: d.driver });
    } catch { setDetail(null); }
    finally { setDetailLoading(false); }
  }

  const [confirmDeleteId, setConfirmDeleteId] = useState('');
  const [deletingId, setDeletingId] = useState('');
  async function deleteRide(r: BackendRideRecord) {
    setDeletingId(r.id);
    setError('');
    try {
      await api.deleteRide(r.id, r.qrToken);
      setMine((list) => list.filter((x) => x.id !== r.id));
      setOpen((list) => list.filter((x) => x.id !== r.id));
      pushNotification('Ride deleted', `${r.from || 'Pickup'} → ${r.to || 'Drop'} was removed.`, 'rides');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not delete ride');
    } finally {
      setDeletingId('');
      setConfirmDeleteId('');
    }
  }

  if (!isConfigured()) {
    return (
      <div className="screen">
        <div className="card">
          <h2>My requests</h2>
          <p className="hint">The backend is not configured in this build, so synced ride requests are unavailable. Local rides still work from the Ride tab.</p>
          <button type="button" className="btn primary" onClick={() => onNavigate('ride')}>Open the Ride tab</button>
        </div>
      </div>
    );
  }

  return (
    <div className="screen">
      <div className="card">
        <div className="trip-head">
          <h2><MapIcon size={18} /> Requests</h2>
          <RefreshButton onRefresh={() => void load(true)} refreshing={refreshing || loading} label="Refresh requests" />
        </div>
        {!user ? (
          <>
            <p className="hint">Sign in to see your synced rides and, for approved drivers, open passenger requests.</p>
            <button type="button" className="btn primary" onClick={() => onNavigate('account')}>Sign in</button>
          </>
        ) : loading && mine.length === 0 && open.length === 0 ? (
          <div className="skeleton"><div className="sk-line" /><div className="sk-line short" /></div>
        ) : (
          <>
            <h3>My rides</h3>
            {mine.length === 0 ? <p className="hint">No synced rides yet. Create one from the Ride tab.</p> : (
              <ul className="trip-list">
                {mine.map((r) => (
                  <li key={r.id}>
                    <span><b>{String(r.from || 'Pickup')}</b> → {String(r.to || 'Drop')}</span>
                    <span className="hint">{statusLabel(r.status)} · {Number(r.km || 0).toFixed(1)} km · ₹{money(Number(r.agreedRate || r.rate || 0))}/km{r.driverName ? ` · ${r.driverName}` : ''} · {r.createdAt ? formatTime(Number(r.createdAt)) : ''}</span>
                    {myDriverId && r.driverId === myDriverId && <span className="badge">Requested for you</span>}
                    {r.finalFare ? <strong>₹{money(Number(r.finalFare))}</strong> : null}
                    <div className="row small" style={{ marginTop: 4 }}>
                      <button type="button" className="btn ghost small" onClick={() => void toggleDetail(r)} aria-expanded={expandedId === r.id}>{expandedId === r.id ? 'Hide details' : 'View details'}</button>
                      {confirmDeleteId === r.id ? (
                        <>
                          <BusyButton className="danger small" busy={deletingId === r.id} busyLabel="Deleting…" onClick={() => void deleteRide(r)}>Confirm delete</BusyButton>
                          <button type="button" className="btn ghost small" onClick={() => setConfirmDeleteId('')}>Keep</button>
                        </>
                      ) : (
                        <button type="button" className="btn ghost small" onClick={() => setConfirmDeleteId(r.id)}>Delete ride</button>
                      )}
                    </div>
                    {expandedId === r.id && (
                      <div className="ride-detail">
                        {detailLoading && !detail ? <div className="skeleton"><div className="sk-line" /><div className="sk-line short" /></div> : detail ? (
                          <>
                            <div className="fare-rows">
                              <div><span>Status</span><b>{statusLabel(detail.ride.status)}</b></div>
                              <div><span>Passenger</span><b>{String(detail.ride.passengerName || 'Passenger')}</b></div>
                              <div><span>Distance</span><b>{Number(detail.ride.km || 0).toFixed(2)} km{detail.ride.etaMin ? ` · ~${detail.ride.etaMin} min` : ''}</b></div>
                              <div><span>Rate</span><b>₹{money(Number(detail.ride.agreedRate || detail.ride.rate || 0))}/km</b></div>
                              {detail.driver && <div><span>Driver</span><b>{detail.driver.name} · {detail.driver.vehicleNo}{detail.driver.vehicleModel ? ` · ${detail.driver.vehicleModel}` : ''}</b></div>}
                              {detail.driver?.licenseNo && <div><span>Licence</span><b>{detail.driver.licenseNo}</b></div>}
                              {detail.driver?.route && <div><span>Driver route</span><b>{detail.driver.route}</b></div>}
                              <div><span>Booked</span><b>{detail.ride.createdAt ? new Date(Number(detail.ride.createdAt)).toLocaleString() : '—'}</b></div>
                              {detail.ride.startAt ? <div><span>Started</span><b>{new Date(Number(detail.ride.startAt)).toLocaleTimeString()}</b></div> : null}
                              {detail.ride.endAt ? <div><span>Ended</span><b>{new Date(Number(detail.ride.endAt)).toLocaleTimeString()}</b></div> : null}
                            </div>
                            {detail.driver && (
                              <div className="doc-grid">
                                {[['Photo', detail.driver.photoUrl], ['Licence', detail.driver.licenseUrl], ['ID', detail.driver.idUrl], ['Vehicle', detail.driver.vehicleUrl]].map(([label, url]) => url ? (
                                  <a key={label} className="doc-link" href={String(url)} target="_blank" rel="noreferrer">
                                    <img src={`https://drive.google.com/thumbnail?id=${(String(url).match(/[-\w]{25,}/) || [''])[0]}&sz=w400`} alt={label} loading="lazy" />
                                    <span>{label}</span>
                                  </a>
                                ) : null)}
                              </div>
                            )}
                            {Number(detail.ride.km || 0) > 0 && (
                              <FareBreakdownView fare={calculateFare(Number(detail.ride.actualKm || detail.ride.km || 0), Number(detail.ride.agreedRate || detail.ride.rate || 12), DEFAULT_FARE_CONFIG)} />
                            )}
                            {detail.offers.length > 0 && (
                              <p className="hint" style={{ margin: 0 }}>
                                Negotiation: {detail.offers.map((o) => `${String(o.role || o.actor || '—')} ₹${money(Number(o.rate || 0))}${o.status ? ` (${String(o.status)})` : ''}`).join(' → ')}
                              </p>
                            )}
                          </>
                        ) : <p className="hint">Could not load details. Refresh and try again.</p>}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}

            <h3 style={{ marginTop: 16 }}>Open passenger requests</h3>
            <p className="hint">Approved drivers can join a waiting request directly.</p>
            {open.length === 0 ? <p className="hint">No open requests right now. Pull refresh to check again.</p> : (
              <ul className="trip-list">
                {open.map((r) => (
                  <li key={r.id}>
                    <span><b>{String(r.from || 'Pickup')}</b> → {String(r.to || 'Drop')}</span>
                    <span className="hint">{Number(r.km || 0).toFixed(1)} km · ₹{money(Number(r.rate || 0))}/km · by {String(r.passengerName || 'Passenger')}</span>
                    <div className="row small">
                      <button type="button" className="btn primary small" onClick={() => joinOpen(r)}>Join request</button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
        {error && <p className="hint error" role="alert">{error}</p>}
        <p className="hint"><UserIcon size={12} /> Rides sync to the backend when you are signed in or share a QR link.</p>
      </div>
    </div>
  );
}
