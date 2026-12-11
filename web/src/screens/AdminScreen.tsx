import { useCallback, useEffect, useState } from 'react';
import { api, isConfigured, type AccountUser, type BackendRideRecord, type DriverRecord } from '../lib/api';
import { money } from '../lib/fare';
import { formatTime } from '../lib/chat';
import { BusyButton, RefreshButton } from '../components/ui';
import { ShieldIcon, CheckIcon, XIcon, TruckIcon } from '../components/Icons';
import type { Tab } from '../components/BottomNav';

interface Props {
  user: AccountUser | null;
  onNavigate: (t: Tab) => void;
}

function cleanStatus(s?: string) {
  const t = String(s || '').trim();
  if (!t || /^https?:/i.test(t) || t.length > 24) return 'Active';
  return t;
}

function docThumb(url?: string) {
  const id = (String(url || '').match(/[-\w]{25,}/) || [''])[0];
  return id ? `https://drive.google.com/thumbnail?id=${id}&sz=w400` : '';
}

/** Admin: stats, driver approvals with documents, ride requests, notifications. */
export function AdminScreen({ user, onNavigate }: Props) {
  const [drivers, setDrivers] = useState<DriverRecord[]>([]);
  const [rides, setRides] = useState<BackendRideRecord[]>([]);
  const [stats, setStats] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState('');
  const [notice, setNotice] = useState('');
  const [noticeTarget, setNoticeTarget] = useState('all');
  const [sending, setSending] = useState(false);
  const [sendProgress, setSendProgress] = useState(0);
  const [sentNote, setSentNote] = useState('');

  const load = useCallback(async (isRefresh = false) => {
    if (!isConfigured() || user?.role !== 'admin') { setLoading(false); return; }
    if (isRefresh) setRefreshing(true); else setLoading(true);
    setError('');
    try {
      const [d, st] = await Promise.all([api.adminListDrivers(), api.adminStats().catch(() => ({} as Record<string, number>))]);
      setDrivers(d);
      setStats(st);
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not load admin data'); }
    try { setRides((await api.listRides()).slice().sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0)).slice(0, 20)); }
    catch { /* rides optional */ }
    setLoading(false);
    setRefreshing(false);
  }, [user?.role]);

  useEffect(() => { void load(); }, [load]);

  async function decide(id: string, approve: boolean) {
    setBusyId(id + (approve ? ':a' : ':r'));
    setError('');
    const nextStatus = approve ? 'APPROVED' : 'REJECTED';
    // Reflect instantly in this list, then confirm with the backend.
    setDrivers((list) => list.map((d) => (d.id === id ? { ...d, status: nextStatus } : d)));
    try {
      await api.adminApprove(id, approve);
      await load(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Action failed');
      await load(true);
    }
    finally { setBusyId(''); }
  }

  async function sendNotice() {
    if (!notice.trim()) { setError('Type a notice message first'); return; }
    setSending(true);
    setSendProgress(40);
    setError('');
    try {
      await api.adminNotify({ title: 'MetrePi notice', body: notice.trim(), target: noticeTarget });
      setSendProgress(100);
      setSentNote(`Notice sent to ${noticeTarget}.`);
      setNotice('');
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not send'); }
    finally { setSending(false); setTimeout(() => setSendProgress(0), 800); }
  }

  if (!isConfigured()) {
    return <div className="screen"><div className="card"><h2>Admin</h2><p className="hint">Backend is not configured in this build.</p></div></div>;
  }
  if (!user) {
    return (
      <div className="screen">
        <div className="card">
          <h2><ShieldIcon size={18} /> Admin</h2>
          <p className="hint">Sign in with an admin account to review drivers and send notices.</p>
          <button type="button" className="btn primary" onClick={() => onNavigate('account')}>Sign in</button>
        </div>
      </div>
    );
  }
  if (user.role !== 'admin') {
    return (
      <div className="screen">
        <div className="card">
          <h2><ShieldIcon size={18} /> Admin</h2>
          <p className="hint">Your account ({user.role}) does not have admin access. Driver approvals are handled by a MetrePi admin.</p>
          <button type="button" className="btn ghost" onClick={() => onNavigate('account')}>Back to account</button>
        </div>
      </div>
    );
  }

  return (
    <div className="screen">
      <div className="card">
        <div className="trip-head">
          <h2><ShieldIcon size={18} /> Admin panel</h2>
          <RefreshButton onRefresh={() => void load(true)} refreshing={refreshing || loading} label="Refresh admin data" />
        </div>
        {loading ? (
          <div className="skeleton"><div className="sk-line" /><div className="sk-line" /><div className="sk-line short" /></div>
        ) : (
          <>
            <div className="stat-chips admin-stats">
              <div><b>{stats.drivers ?? drivers.length}</b><span>Drivers</span></div>
              <div><b>{stats.pending ?? drivers.filter((d) => d.status === 'PENDING').length}</b><span>Pending</span></div>
              <div><b>{stats.approved ?? drivers.filter((d) => d.status === 'APPROVED').length}</b><span>Approved</span></div>
              <div><b>{stats.rides ?? rides.length}</b><span>Rides</span></div>
            </div>

            <h3 style={{ marginTop: 16 }}><TruckIcon size={16} /> Driver applications</h3>
            {drivers.length === 0 ? <p className="hint">No driver applications yet.</p> : drivers.map((d) => (
              <div key={d.id} className="admin-row admin-driver">
                <div className="admin-driver-main">
                  <b>{d.name}</b> · {d.vehicleNo} {d.vehicleType ? `· ${d.vehicleType}` : ''}<br />
                  <small>{cleanStatus(d.status)} · licence {d.licenseNo} · ₹{money(Number(d.preferredRate || 12))}/km</small>
                  <div className="doc-grid admin-docs">
                    {[['Licence', d.licenseUrl], ['ID proof', d.idUrl], ['Vehicle', d.vehicleUrl], ['Photo', d.photoUrl]].map(([label, url]) => (
                      url ? (
                        <a key={label} className="doc-link" href={String(url)} target="_blank" rel="noreferrer">
                          <img src={docThumb(String(url))} alt={label} loading="lazy" />
                          <span>{label}</span>
                        </a>
                      ) : null
                    ))}
                  </div>
                </div>
                <div className="admin-actions">
                  <BusyButton className="primary small" busy={busyId === d.id + ':a'} busyLabel="Approving…" onClick={() => void decide(d.id, true)}><CheckIcon size={14} /> Approve</BusyButton>
                  <BusyButton className="ghost small" busy={busyId === d.id + ':r'} busyLabel="Rejecting…" onClick={() => void decide(d.id, false)}><XIcon size={14} /> Reject</BusyButton>
                </div>
              </div>
            ))}

            <div className="notice-box" style={{ marginTop: 16 }}>
              <label className="field-label">Send notification to users / drivers</label>
              <div className="field-row single">
                <input value={notice} onChange={(e) => setNotice(e.target.value)} placeholder="Message for riders and drivers…" />
                <select value={noticeTarget} onChange={(e) => setNoticeTarget(e.target.value)} aria-label="Notification audience">
                  <option value="all">All</option><option value="users">Users</option><option value="drivers">Drivers</option>
                </select>
              </div>
              <BusyButton className="primary small" busy={sending} progress={sendProgress} busyLabel="Sending notice…" onClick={sendNotice}>Send notification</BusyButton>
              {sentNote && <p className="hint">{sentNote}</p>}
            </div>

            <h3>Ride requests</h3>
            {rides.length === 0 ? <p className="hint">No rides recorded yet.</p> : (
              <ul className="trip-list">
                {rides.map((r) => (
                  <li key={r.id}>
                    <span><b>{String(r.from || 'Pickup')}</b> → {String(r.to || 'Drop')}</span>
                    <span className="hint">{String(r.status || 'PENDING')} · {Number(r.km || 0).toFixed(1)} km · ₹{money(Number(r.agreedRate || r.rate || 0))}/km · {r.passengerName || 'Passenger'} {r.driverName ? `· ${r.driverName}` : ''} · {r.createdAt ? formatTime(Number(r.createdAt)) : ''}</span>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
        {error && <p className="hint error" role="alert">{error}</p>}
      </div>
    </div>
  );
}
