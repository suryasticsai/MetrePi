import { useEffect, useState } from 'react';
import { api, setUser, type AccountUser, type DriverRecord } from '../lib/api';
import { CameraIcon, CheckIcon, ShieldIcon, XIcon } from './Icons';

interface Props { user: AccountUser; onUser: (u: AccountUser) => void; onLogout: () => void }

function initials(n: string) { const t = (n || '').trim(); return t ? t.split(/\s+/).map((x) => x[0]).slice(0, 2).join('').toUpperCase() : 'MP'; }

/** Account + driver KYC submission + admin approvals. */
export function ProfileCard({ user, onUser, onLogout }: Props) {
  const [driver, setDriver] = useState<DriverRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [progress, setProgress] = useState(0);
  const [busy, setBusy] = useState(false);
  const [adminDrivers, setAdminDrivers] = useState<DriverRecord[]>([]);

  // form
  const [form, setForm] = useState({ name: user.name, vehicleNo: '', vehicleModel: '', vehicleType: 'Auto', licenseNo: '', idProofType: 'Aadhaar', idProofNo: '', route: '', mileage: '', preferredRate: '12' });
  const [files, setFiles] = useState<Record<string, File | null>>({ photo: null, license: null, id: null, vehicle: null });

  useEffect(() => {
    let alive = true;
    (async () => {
      try { const me = await api.me(); if (alive) { setDriver(me.driver || null); if (me.user) onUser(me.user); } }
      catch (e) { if (alive) setError(e instanceof Error ? e.message : ''); }
      finally { if (alive) setLoading(false); }
      if (user.role === 'admin') { try { const d = await api.adminListDrivers(); if (alive) setAdminDrivers(d); } catch { /* ignore */ } }
    })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));

  async function submitKyc() {
    setError('');
    if (!form.vehicleNo.trim() || !form.licenseNo.trim() || !form.idProofNo.trim()) { setError('Vehicle number, licence and ID proof are required'); return; }
    const missing = Object.keys(files).filter((k) => !files[k]);
    if (missing.length) { setError('Please upload: ' + missing.join(', ')); return; }
    setBusy(true); setProgress(5);
    try {
      const docs: Record<string, string> = {};
      let done = 0;
      for (const k of Object.keys(files)) {
        const f = files[k];
        if (!f) continue;
        const up = await api.uploadFile(f);
        docs[k + 'FileId'] = up.fileId; docs[k + 'Url'] = up.url;
        done++; setProgress(10 + (done / 4) * 80);
      }
      setProgress(92);
      const d = await api.registerDriver({ ...form, preferredRate: Number(form.preferredRate) || 12, mileage: form.mileage, ...docs });
      setDriver(d); setProgress(100);
      const me = await api.me(); if (me.user) { setUser(me.user); onUser(me.user); }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not submit');
    } finally { setBusy(false); setTimeout(() => setProgress(0), 900); }
  }

  async function decide(id: string, approve: boolean) {
    try { await api.adminApprove(id, approve); setAdminDrivers(await api.adminListDrivers()); }
    catch (e) { setError(e instanceof Error ? e.message : ''); }
  }

  const docRow = (label: string, url?: string) => url ? (
    <a className="doc-link" href={url} target="_blank" rel="noreferrer">
      <img src={`https://drive.google.com/thumbnail?id=${(url.match(/[-\w]{25,}/) || [''])[0]}&sz=w400`} alt={label} loading="lazy" />
      <span>{label}</span>
    </a>
  ) : null;

  return (
    <div className="profile-page">
      <div className="card profile-head">
        {driver?.photoUrl ? <img className="avatar-xl" src={`https://drive.google.com/thumbnail?id=${(driver.photoUrl.match(/[-\w]{25,}/) || [''])[0]}&sz=w200`} alt="Driver" /> : <div className="avatar-xl">{initials(user.name)}</div>}
        <div className="profile-id">
          <h2>{user.name}</h2>
          <p className="hint">{user.email || user.phone}</p>
          <span className={`badge state-${(user.role === 'driver' ? 'in_progress' : 'agreed')}`}>{user.role === 'driver' ? 'Driver' : user.role === 'admin' ? 'Admin' : 'Passenger'}</span>
          {driver && <span className="badge" style={{ marginLeft: 6 }}>{driver.status}</span>}
        </div>
        <button type="button" className="btn ghost" onClick={onLogout}>Sign out</button>
      </div>

      {loading ? <div className="card skeleton"><div className="sk-line" /><div className="sk-line short" /></div> : driver ? (
        <div className="card">
          <h3>Driver profile</h3>
          <div className="fare-rows">
            <div><span>Vehicle</span><b>{driver.vehicleNo} · {driver.vehicleType}</b></div>
            <div><span>Licence</span><b>{driver.licenseNo}</b></div>
            <div><span>ID proof</span><b>{driver.idProofType} · {driver.idProofNo}</b></div>
            <div><span>Preferred</span><b>₹{Number(driver.preferredRate || 12).toFixed(1)}/km</b></div>
            <div><span>Status</span><b>{driver.status}</b></div>
          </div>
          <div className="doc-grid">
            {docRow('Licence', driver.licenseUrl)}
            {docRow('ID proof', driver.idUrl)}
            {docRow('Vehicle', driver.vehicleUrl)}
            {docRow('Photo', driver.photoUrl)}
          </div>
        </div>
      ) : (
        <div className="card">
          <h3>Become a driver</h3>
          <p className="hint">Submit KYC. An admin must approve you before you can accept rides.</p>
          <div className="group-title">Personal</div>
          <label className="field-label">Full name</label>
          <input value={form.name} onChange={set('name')} />
          <div className="group-title">Vehicle</div>
          <label className="field-label">Vehicle number</label>
          <input value={form.vehicleNo} onChange={set('vehicleNo')} placeholder="AP 07 AX 4821" />
          <div className="field-row">
            <div><label className="field-label">Model</label><input value={form.vehicleModel} onChange={set('vehicleModel')} placeholder="Bajaj RE" /></div>
            <div><label className="field-label">Type</label><select value={form.vehicleType} onChange={set('vehicleType')}><option>Auto</option><option>Shared</option><option>Cab</option><option>Truck</option><option>Two wheeler</option></select></div>
          </div>
          <div className="field-row">
            <div><label className="field-label">Mileage (km/l)</label><input value={form.mileage} onChange={set('mileage')} inputMode="decimal" /></div>
            <div><label className="field-label">Preferred ₹/km</label><input value={form.preferredRate} onChange={set('preferredRate')} inputMode="decimal" /></div>
          </div>
          <div className="group-title">Documents</div>
          <label className="field-label">Licence number</label>
          <input value={form.licenseNo} onChange={set('licenseNo')} />
          <div className="field-row">
            <div><label className="field-label">ID type</label><select value={form.idProofType} onChange={set('idProofType')}><option>Aadhaar</option><option>Voter ID</option><option>Passport</option></select></div>
            <div><label className="field-label">ID number</label><input value={form.idProofNo} onChange={set('idProofNo')} /></div>
          </div>
          <label className="field-label">Regular route (optional)</label>
          <input value={form.route} onChange={set('route')} placeholder="Kothapet to AU College" />
          <div className="upload-grid">
            {(['photo', 'license', 'id', 'vehicle'] as const).map((k) => (
              <label key={k} className="upload">
                <CameraIcon size={18} />
                <span>{k === 'id' ? 'ID scan' : k === 'photo' ? 'Photo' : k === 'license' ? 'Licence scan' : 'Vehicle photo'}</span>
                <small>{files[k] ? files[k]?.name : 'Add file'}</small>
                <input type="file" accept="image/*,application/pdf" onChange={(e) => setFiles((f) => ({ ...f, [k]: e.target.files?.[0] || null }))} hidden />
              </label>
            ))}
          </div>
          <button type="button" className="btn primary" onClick={submitKyc} disabled={busy}>{busy ? 'Uploading documents…' : 'Submit for approval'}</button>
          {progress > 0 && <div className="progress-bar" aria-label="Upload progress"><i style={{ width: `${progress}%` }} /></div>}
        </div>
      )}

      {user.role === 'admin' && (
        <div className="card">
          <h3><ShieldIcon size={16} /> Admin: driver approvals</h3>
          {adminDrivers.length === 0 ? <p className="hint">No driver applications.</p> : adminDrivers.map((d) => (
            <div key={d.id} className="admin-row">
              <div><b>{d.name}</b> · {d.vehicleNo}<br /><small>{d.status} · {d.licenseNo}</small></div>
              <div className="admin-actions">
                <button type="button" className="btn primary small" onClick={() => decide(d.id, true)}><CheckIcon size={14} /> Approve</button>
                <button type="button" className="btn ghost small" onClick={() => decide(d.id, false)}><XIcon size={14} /> Reject</button>
              </div>
            </div>
          ))}
        </div>
      )}

      {error && <p className="hint error" role="alert">{error}</p>}
    </div>
  );
}
