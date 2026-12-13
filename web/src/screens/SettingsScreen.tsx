import { useEffect, useState } from 'react';
import { api, getToken, isConfigured, logout as apiLogout, setUser, type AccountUser } from '../lib/api';
import { storage } from '../lib/storage';
import { DEFAULT_FARE_CONFIG } from '../lib/constants';
import { money } from '../lib/fare';
import { currentLocation, reverseGeocode } from '../lib/geocode';
import { randomId } from '../lib/ids';
import { RateEditor } from '../components/RateEditor';
import { DriverQrCard } from '../components/DriverQrCard';
import { BusyButton, RefreshButton } from '../components/ui';
import { BellIcon, CameraIcon, PinIcon, SettingsIcon, ShieldIcon } from '../components/Icons';
import { pushNotification } from '../lib/notifications';
import { presenceSettingOn, setPresenceSetting } from '../hooks/usePresence';
import type { Tab } from '../components/BottomNav';

interface Props {
  user: AccountUser | null;
  onUser: (u: AccountUser | null) => void;
  onNavigate: (t: Tab) => void;
}

interface SavedPlace { id: string; label: string; lat: number; lng: number }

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

/** Settings: rate, saved places, emergency contact, backend health, account. */
export function SettingsScreen({ user, onUser, onNavigate }: Props) {
  const configured = isConfigured();
  const [emergency, setEmergency] = useState(storage.getEmergencyContact());
  const [places, setPlaces] = useState<SavedPlace[]>(() => storage.getSavedPlaces());
  const [placeLabel, setPlaceLabel] = useState('');
  const [addingPlace, setAddingPlace] = useState(false);
  const [placeError, setPlaceError] = useState('');
  const [pingState, setPingState] = useState<'idle' | 'busy' | 'ok' | 'err'>('idle');
  const [clearing, setClearing] = useState(false);
  const [presenceOn, setPresenceOn] = useState(presenceSettingOn());
  const [driverApproved, setDriverApproved] = useState(false);
  const [driverRecord, setDriverRecord] = useState<import('../lib/api').DriverRecord | null>(null);
  const cfg = DEFAULT_FARE_CONFIG;
  const [editName, setEditName] = useState(user?.name || '');
  const [editUpi, setEditUpi] = useState(user?.upiId || '');
  const [avatar, setAvatar] = useState(localStorage.getItem('mp2.avatar') || '');
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileNote, setProfileNote] = useState('');
  useEffect(() => { setEditName(user?.name || ''); setEditUpi(user?.upiId || ''); }, [user?.name, user?.upiId]);

  async function saveProfile() {
    if (!user) return;
    setSavingProfile(true);
    setProfileNote('');
    try {
      const u = await api.registerUser({ name: editName.trim(), upiId: editUpi.trim(), preferredRate: user.preferredRate || 12 });
      setUser(u);
      onUser(u);
      setProfileNote('Profile saved.');
      pushNotification('Profile updated', 'Your details were saved.', 'profile');
    } catch (e) {
      setProfileNote(e instanceof Error ? e.message : 'Could not save profile');
    } finally { setSavingProfile(false); }
  }
  async function pickAvatar(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    if (!f) return;
    try {
      const data = await resizeImage(f);
      setAvatar(data);
      localStorage.setItem('mp2.avatar', data);
      setProfileNote('Photo updated on this device.');
    } catch (err) {
      setProfileNote(err instanceof Error ? err.message : 'Not an image');
    }
  }

  useEffect(() => { storage.setEmergencyContact(emergency); }, [emergency]);
  useEffect(() => { storage.setSavedPlaces(places); }, [places]);

  useEffect(() => {
    let alive = true;
    if (!user || !getToken()) return;
    api.me().then((me) => {
      if (!alive || !me.driver) return;
      setDriverRecord(me.driver);
      setDriverApproved(me.driver.status === 'APPROVED');
    }).catch(() => { /* guest settings still work */ });
    return () => { alive = false; };
  }, [user]);

  async function saveRate(rate: number): Promise<string> {
    if (!user || !getToken()) return 'Saved on this device. Sign in to sync it to your account.';
    const u = await api.registerUser({ name: user.name, upiId: user.upiId || '', preferredRate: rate });
    setUser(u);
    onUser(u);
    return 'Saved to your account.';
  }

  async function checkBackend() {
    if (!configured) { setPingState('err'); return; }
    setPingState('busy');
    try {
      await api.ping();
      setPingState('ok');
      pushNotification('Backend reachable', 'MetrePi sync is available.', 'settings');
    } catch {
      setPingState('err');
    }
  }

  async function addCurrentPlace() {
    setAddingPlace(true);
    setPlaceError('');
    try {
      const loc = await currentLocation();
      const label = placeLabel.trim() || await reverseGeocode(loc.lat, loc.lng);
      setPlaces((p) => [{ id: randomId(6), label, lat: loc.lat, lng: loc.lng }, ...p].slice(0, 20));
      setPlaceLabel('');
    } catch (e) {
      setPlaceError(e instanceof Error ? e.message : 'Could not get current location');
    } finally { setAddingPlace(false); }
  }

  function clearLocalData() {
    setClearing(true);
    storage.setTrip(null);
    storage.setHistory([]);
    storage.setDriver(null);
    pushNotification('Local data cleared', 'Saved trips and local driver profile were removed from this device.', 'settings');
    setTimeout(() => setClearing(false), 600);
  }

  function signOut() {
    apiLogout();
    onUser(null);
    onNavigate('home');
  }

  return (
    <div className="screen">
      <div className="card">
        <div className="trip-head">
          <h2><SettingsIcon size={18} /> Settings</h2>
          <RefreshButton onRefresh={checkBackend} refreshing={pingState === 'busy'} label="Check backend connection" />
        </div>

        <div className="fare-rows">
          <div><span>Account</span><b>{user ? `${user.name} · ${user.role}` : 'Guest'}</b></div>
          <div><span>Backend sync</span><b>{configured ? (pingState === 'ok' ? 'Connected' : pingState === 'err' ? 'Configured, unreachable' : 'Configured') : 'Not configured'}</b></div>
          <div><span>Fair band enforced</span><b>₹{money(cfg.rateFloor)}–₹{money(cfg.rateCeiling)}/km</b></div>
        </div>
        <div className="row small">
          <BusyButton busy={pingState === 'busy'} busyLabel="Checking…" onClick={checkBackend}>Check connection</BusyButton>
          {user?.role === 'admin' && <button type="button" className="btn ghost" onClick={() => onNavigate('admin')}><ShieldIcon size={14} /> Admin panel</button>}
          <button type="button" className="btn ghost" onClick={() => onNavigate('account')}><BellIcon size={14} /> Account &amp; notifications</button>
        </div>
        {!user && <p className="hint">Sign in from the Account tab to sync your rate, KYC and rides.</p>}
      </div>

      {user && (
        <div className="card">
          <h3>Edit profile</h3>
          <div className="avatar-edit">
            {avatar ? <img className="avatar-lg" src={avatar} alt="Avatar" /> : <div className="avatar-lg">{(user.name || 'MP').slice(0, 2).toUpperCase()}</div>}
            <label className="btn ghost small"><CameraIcon size={14} /> Change photo<input type="file" accept="image/*" onChange={pickAvatar} hidden /></label>
          </div>
          <label className="field-label">Name</label>
          <input value={editName} onChange={(e) => setEditName(e.target.value)} />
          <label className="field-label">UPI ID (for payouts / receiving fare)</label>
          <input value={editUpi} onChange={(e) => setEditUpi(e.target.value)} placeholder="name@upi" />
          <div className="row small">
            <BusyButton className="primary" busy={savingProfile} busyLabel="Saving…" onClick={saveProfile}>Save profile</BusyButton>
            <button type="button" className="btn ghost" onClick={() => onNavigate('account')}>View profile card</button>
          </div>
          {profileNote && <p className="hint" role="status">{profileNote}</p>}
        </div>
      )}

      <div className="card">
        <h3>Price per km</h3>
        <RateEditor onSave={saveRate} label="Default price per km" />
      </div>

      <div className="card">
        <h3><PinIcon size={16} /> Saved places</h3>
        <label className="field-label">Label (optional)</label>
        <input value={placeLabel} onChange={(e) => setPlaceLabel(e.target.value)} placeholder="Home, Office…" />
        <div className="row small">
          <BusyButton busy={addingPlace} busyLabel="Finding you…" onClick={addCurrentPlace}>Save current location</BusyButton>
        </div>
        {placeError && <p className="hint error">{placeError}</p>}
        {places.length === 0 ? <p className="hint">No saved places yet. Save Home or Office for faster ride setup.</p> : (
          <ul className="trip-list">
            {places.map((p) => (
              <li key={p.id}>
                <span><b>{p.label}</b></span>
                <span className="hint coords">{p.lat.toFixed(5)}, {p.lng.toFixed(5)}</span>
                <button type="button" className="btn ghost small" onClick={() => setPlaces((list) => list.filter((x) => x.id !== p.id))}>Remove</button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="card">
        <h3>Live discovery (radar)</h3>
        <label className="checkbox">
          <input
            type="checkbox"
            checked={presenceOn}
            onChange={(e) => { setPresenceOn(e.target.checked); setPresenceSetting(e.target.checked); }}
          />
          Show my live location to other MetrePi users on the map
        </label>
        <p className="hint">Passengers can tap your pin to request you directly; drivers can spot nearby passengers. Only your name, vehicle and rate are shown — never phone or email. Turn off anytime for privacy.</p>
      </div>

      <div className="card">
        <h3>Safety &amp; local data</h3>
        <label className="field-label">Emergency contact (SOS)</label>
        <input type="tel" value={emergency} onChange={(e) => setEmergency(e.target.value)} placeholder="+91…" />
        <div className="row small">
          <BusyButton className="danger" busy={clearing} busyLabel="Clearing…" onClick={clearLocalData}>Clear local trip data</BusyButton>
          {user ? (
            <button type="button" className="btn ghost" onClick={signOut}>Sign out</button>
          ) : (
            <button type="button" className="btn primary" onClick={() => onNavigate('account')}>Sign in</button>
          )}
        </div>
      </div>

      {driverRecord && driverApproved && <DriverQrCard driver={driverRecord} />}

      <div className="card" style={{ textAlign: 'center' }}>
        <p className="hint" style={{ margin: '0 0 8px' }}>MetrePi web · Dec 2026 build · zero commission, always</p>
        <button type="button" className="btn ghost small" onClick={() => window.location.reload()}>Check for updates</button>
      </div>
    </div>
  );
}
