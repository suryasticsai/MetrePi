import { useCallback, useEffect, useState } from 'react';
import { api, getUser, isConfigured, type BackendRideRecord } from '../lib/api';
import { backendRideToTrip } from '../lib/backendSync';
import { buildInvite } from '../lib/qr';
import { money } from '../lib/fare';
import { formatTime } from '../lib/chat';
import { DEFAULT_FARE_CONFIG } from '../lib/constants';
import { BusyButton, RefreshButton } from '../components/ui';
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
    setLoading(false);
    setRefreshing(false);
  }, []);

  useEffect(() => { void load(); }, [load]);

  function joinOpen(r: BackendRideRecord) {
    const trip = backendRideToTrip(r, [], null, DEFAULT_FARE_CONFIG);
    onJoin(buildInvite(trip));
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
                    {r.finalFare ? <strong>₹{money(Number(r.finalFare))}</strong> : null}
                    <div className="row small" style={{ marginTop: 4 }}>
                      {confirmDeleteId === r.id ? (
                        <>
                          <BusyButton className="danger small" busy={deletingId === r.id} busyLabel="Deleting…" onClick={() => void deleteRide(r)}>Confirm delete</BusyButton>
                          <button type="button" className="btn ghost small" onClick={() => setConfirmDeleteId('')}>Keep</button>
                        </>
                      ) : (
                        <button type="button" className="btn ghost small" onClick={() => setConfirmDeleteId(r.id)}>Delete ride</button>
                      )}
                    </div>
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
