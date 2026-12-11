import { useCallback, useEffect, useRef, useState } from 'react';
import { pushNotification } from '../lib/notifications';
import { api, setUser, type AccountUser, type DriverRecord } from '../lib/api';
import { CameraIcon, ShieldIcon } from './Icons';
import { BusyButton, RefreshButton } from './ui';
import { DriverQrCard } from './DriverQrCard';

interface Props { user: AccountUser; onUser: (u: AccountUser) => void; onLogout: () => void; onOpenAdmin?: () => void }

function initials(n: string) { const t = (n || '').trim(); return t ? t.split(/\s+/).map((x) => x[0]).slice(0, 2).join('').toUpperCase() : 'MP'; }

/** Status values can be junk from old sheet rows; never render a URL or a long string. */
function cleanStatus(s?: string) {
  const t = String(s || '').trim();
  if (!t || /^https?:/i.test(t) || t.length > 24) return 'Active';
  return t;
}

function resizeImage(file: File, max = 256): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const scale = Math.min(1, max / Math.max(img.width, img.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      const ctx = canvas.getContext('2d');
      URL.revokeObjectURL(url);
      if (!ctx) { reject(new Error('Could not read image')); return; }
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL('image/jpeg', 0.85));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Not an image')); };
    img.src = url;
  });
}

/** Account, driver KYC submission and admin approvals. */
export function ProfileCard({ user, onUser, onLogout, onOpenAdmin }: Props) {
  const [driver, setDriver] = useState<DriverRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [progress, setProgress] = useState(0);
  const [busy, setBusy] = useState(false);
  const [avatar, setAvatar] = useState(localStorage.getItem('mp2.avatar') || '');
  const [editingKyc, setEditingKyc] = useState(false);
  const [editProfile, setEditProfile] = useState({ name: user.name, upiId: user.upiId || '', preferredRate: String(user.preferredRate || 12) });

  // KYC form
  const [form, setForm] = useState({ name: user.name, vehicleNo: '', vehicleModel: '', vehicleType: 'Auto', licenseNo: '', idProofType: 'Aadhaar', idProofNo: '', route: '', mileage: '', preferredRate: '12' });
  const [files, setFiles] = useState<Record<string, File | null>>({ photo: null, license: null, id: null, vehicle: null });

  const loadMe = useCallback(async () => {
    try { const me = await api.me(); setDriver(me.driver || null); if (me.user) onUser(me.user); }
    catch (e) { setError(e instanceof Error ? e.message : ''); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { void loadMe(); }, [loadMe]);

  // Approval reflection: while KYC is pending, re-check every 6s so an admin
  // approval shows up here (and in the header avatar/account) without a manual reload.
  const prevStatusRef = useRef<string>('');
  useEffect(() => {
    const status = driver?.status || '';
    if (status && prevStatusRef.current && prevStatusRef.current !== status) {
      if (status === 'APPROVED') {
        pushNotification('KYC approved 🎉', `You are now an approved MetrePi driver (${driver?.vehicleNo || ''}). Your profile QR is live.`, 'kyc');
        try { navigator.vibrate?.([60, 40, 60]); } catch { /* unsupported */ }
      } else if (status === 'REJECTED') {
        pushNotification('KYC rejected', 'Your driver application was rejected. Update your documents and resubmit.', 'kyc');
      }
    }
    if (status) prevStatusRef.current = status;
  }, [driver?.status, driver?.vehicleNo]);

  useEffect(() => {
    if (driver?.status !== 'PENDING') return;
    const t = setInterval(() => void loadMe(), 6000);
    return () => clearInterval(t);
  }, [driver?.status, loadMe]);

  // KYC completeness meter (unique tiny delight): fields + documents present.
  const kycCompleteness = Math.round(([
    !!driver?.vehicleNo, !!driver?.licenseNo, !!driver?.idProofNo, !!driver?.vehicleType,
    !!driver?.photoUrl, !!driver?.licenseUrl, !!driver?.idUrl, !!driver?.vehicleUrl,
  ].filter(Boolean).length) / 8 * 100);
  const [checking, setChecking] = useState(false);
  async function checkStatus() {
    setChecking(true);
    try { await loadMe(); } finally { setChecking(false); }
  }

  const set =
    (k: keyof typeof form) =>
    (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
      setForm((f) => ({ ...f, [k]: e.target.value }));

  function beginKycUpdate() {
    if (driver) setForm((f) => ({ ...f, name: driver.name, vehicleNo: driver.vehicleNo, vehicleModel: driver.vehicleModel || '', vehicleType: driver.vehicleType || 'Auto', licenseNo: driver.licenseNo, idProofType: driver.idProofType || 'Aadhaar', idProofNo: driver.idProofNo || '', route: driver.route || '', mileage: driver.mileage || '', preferredRate: String(driver.preferredRate || 12) }));
    setEditingKyc(true);
    setTimeout(() => document.getElementById('kyc-form')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 0);
  }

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
      const d = await api.registerDriver({ ...form, preferredRate: Number(form.preferredRate) || 12, ...docs });
      setDriver(d); setEditingKyc(false); setProgress(100);
      const me = await api.me(); if (me.user) { setUser(me.user); onUser(me.user); }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not submit');
    } finally { setBusy(false); setTimeout(() => setProgress(0), 900); }
  }

  async function saveProfile() {
    setBusy(true); setError('');
    try {
      const u = await api.registerUser({ name: editProfile.name, upiId: editProfile.upiId, preferredRate: Number(editProfile.preferredRate) || 12 });
      setUser(u); onUser(u);
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not save'); }
    finally { setBusy(false); }
  }

  async function pickAvatar(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    if (!f) return;
    try { const data = await resizeImage(f); setAvatar(data); localStorage.setItem('mp2.avatar', data); }
    catch (err) { setError(err instanceof Error ? err.message : 'Not an image'); }
  }

  const docRow = (label: string, url?: string) => url ? (
    <a className="doc-link" href={url} target="_blank" rel="noreferrer">
      <img src={`https://drive.google.com/thumbnail?id=${(url.match(/[-\w]{25,}/) || [''])[0]}&sz=w400`} alt={label} loading="lazy" />
      <span>{label}</span>
    </a>
  ) : null;

  const roleLabel = user.role === 'driver' ? 'Driver' : user.role === 'admin' ? 'Admin' : 'Passenger';
  const avatarSrc = avatar || (driver?.photoUrl ? `https://drive.google.com/thumbnail?id=${(driver.photoUrl.match(/[-\w]{25,}/) || [''])[0]}&sz=w200` : '');

  return (
    <div className="profile-page">
      <div className="card profile-head">
        <div className="profile-head">
          <RefreshButton onRefresh={() => void loadMe()} refreshing={loading} label="Refresh profile" />
          <div className="big-av">{avatarSrc ? <img className="avatar-xl" src={avatarSrc} alt="Profile" /> : <div className="avatar-xl">{initials(user.name)}</div>}</div>
          <div className="profile-id">
            <h2>{user.name}</h2>
            <p className="muted">{user.email || user.phone}</p>
            <span className="badge">{roleLabel}</span>
            <span className="badge" style={{ marginLeft: 6 }}>{cleanStatus(user.status)}</span>
          </div>
          <button type="button" className="btn ghost" onClick={onLogout}>Sign out</button>
        </div>
      </div>

      {loading ? (
        <div className="card skeleton"><div className="sk-line" /><div className="sk-line short" /></div>
      ) : (
        <>
          {driver && (
            <div className="card">
              <h3>Driver KYC</h3>
              <div className="fare-rows">
                <div><span>Vehicle</span><b>{driver.vehicleNo} · {driver.vehicleType}</b></div>
                <div><span>Licence</span><b>{driver.licenseNo}</b></div>
                <div><span>Preferred</span><b>₹{Number(driver.preferredRate || 12).toFixed(1)}/km</b></div>
                <div><span>Status</span><b>{cleanStatus(driver.status)}</b></div>
              </div>
              <div className="kyc-meter">
                <div className="kyc-meter-bar" role="progressbar" aria-valuenow={kycCompleteness} aria-valuemin={0} aria-valuemax={100} aria-label="KYC completeness">
                  <i style={{ width: `${kycCompleteness}%` }} />
                </div>
                <p className="hint">Profile completeness {kycCompleteness}%{driver.status === 'APPROVED' ? ' · approved — your documents are public view links' : ''}</p>
              </div>
              {driver.status === 'PENDING' && (
                <div className="banner" style={{ marginTop: 4, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <span style={{ fontSize: 13 }}>Waiting for admin approval… this page auto-refreshes.</span>
                  <BusyButton className="small" busy={checking} busyLabel="Checking…" onClick={checkStatus}>Check now</BusyButton>
                </div>
              )}
              {driver.status === 'APPROVED' && (
                <p className="hint" style={{ color: 'var(--primary)', fontWeight: 700 }}>Approved driver — you can accept rides and share your profile QR below. 🎉</p>
              )}
              <div className="doc-grid">
                {docRow('Licence', driver.licenseUrl)}
                {docRow('ID proof', driver.idUrl)}
                {docRow('Vehicle', driver.vehicleUrl)}
                {docRow('Photo', driver.photoUrl)}
              </div>
              {!editingKyc && <button type="button" className="btn ghost" style={{ marginTop: 10 }} onClick={beginKycUpdate}>Update KYC documents</button>}
            </div>
          )}

          {(editingKyc || !driver) && (
            <div className="card" id="kyc-form">
              <h3>{driver ? 'Update KYC' : 'Become a driver'}</h3>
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
                {(['photo', 'license', 'id', 'vehicle'] as const).map((k) => {
                  const existingUrl = k === 'photo' ? driver?.photoUrl : k === 'license' ? driver?.licenseUrl : k === 'id' ? driver?.idUrl : driver?.vehicleUrl;
                  return (
                    <label key={k} className="upload">
                      <CameraIcon size={18} />
                      <span>{k === 'id' ? 'ID scan' : k === 'photo' ? 'Photo' : k === 'license' ? 'Licence scan' : 'Vehicle photo'}</span>
                      <small>{files[k] ? files[k]?.name : existingUrl ? 'Change file' : 'Add file'}</small>
                      {existingUrl && <a className="hint" href={existingUrl} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}>View current</a>}
                      <input type="file" accept="image/*,application/pdf" onChange={(e) => setFiles((f) => ({ ...f, [k]: e.target.files?.[0] || null }))} hidden />
                    </label>
                  );
                })}
              </div>
              <BusyButton className="primary" busy={busy} progress={progress || (busy ? 20 : undefined)} busyLabel="Uploading documents…" onClick={submitKyc}>Submit for approval</BusyButton>
              {driver && <button type="button" className="btn ghost" style={{ marginTop: 8 }} onClick={() => setEditingKyc(false)}>Cancel</button>}
              {progress > 0 && <div className="progress-bar" aria-label="Upload progress"><i style={{ width: `${progress}%` }} /></div>}
            </div>
          )}

          <div className="card">
            <h3>Update profile</h3>
            <div className="profile-edit">
              <div className="avatar-edit">
                {avatarSrc ? <img className="avatar-lg" src={avatarSrc} alt="Avatar" /> : <div className="avatar-lg">{initials(user.name)}</div>}
                <label className="btn ghost small"><CameraIcon size={14} /> Change photo<input type="file" accept="image/*" onChange={pickAvatar} hidden /></label>
              </div>
              <label className="field-label">Name</label>
              <input value={editProfile.name} onChange={(e) => setEditProfile((p) => ({ ...p, name: e.target.value }))} />
              <label className="field-label">UPI ID (for payouts)</label>
              <input value={editProfile.upiId} onChange={(e) => setEditProfile((p) => ({ ...p, upiId: e.target.value }))} placeholder="name@upi" />
              <label className="field-label">Preferred ₹/km</label>
              <input value={editProfile.preferredRate} onChange={(e) => setEditProfile((p) => ({ ...p, preferredRate: e.target.value }))} inputMode="decimal" />
              <BusyButton className="primary" busy={busy} busyLabel="Saving profile…" onClick={saveProfile}>Save profile</BusyButton>
            </div>
          </div>
        </>
      )}

      {driver && <DriverQrCard driver={driver} />}

      {user.role === 'admin' && (
        <div className="card">
          <h3><ShieldIcon size={16} /> Admin</h3>
          <p className="hint">Review KYC documents, approve drivers, view ride requests and send notifications from the admin panel.</p>
          <button type="button" className="btn primary" onClick={() => onOpenAdmin?.()}>Open admin panel</button>
        </div>
      )}

      {error && <p className="hint error" role="alert">{error}</p>}
    </div>
  );
}
