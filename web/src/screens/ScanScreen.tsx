import { useEffect, useState } from 'react';
import { QrScanner } from '../components/QrScanner';
import { CameraIcon, CheckIcon } from '../components/Icons';
import { parseScannedQr } from '../lib/sharelink';
import { money } from '../lib/fare';
import { api, isConfigured, type DriverRecord } from '../lib/api';
import { RefreshButton } from '../components/ui';
import type { TripInvite } from '../lib/types';

type DriverView = DriverRecord & { approved?: boolean };

interface Props {
  onJoin: (invite: TripInvite) => void;
  onView?: (invite: TripInvite) => void;
  initialDriver?: DriverView | null;
}

/** Scan a MetrePi QR (trip invite or driver profile) or paste the link. */
export function ScanScreen({ onJoin, onView, initialDriver }: Props) {
  const [scanning, setScanning] = useState(false);
  const [paste, setPaste] = useState('');
  const [error, setError] = useState('');
  const [driver, setDriver] = useState<DriverView | null>(initialDriver ?? null);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    if (initialDriver) setDriver(initialDriver);
  }, [initialDriver]);

  async function enrichDriver(d: DriverView) {
    setDriver(d);
    if (isConfigured() && d.id) {
      try {
        const fresh = await api.getPublicDriver(d.id);
        setDriver({ ...d, ...fresh, approved: true });
      } catch { /* keep QR payload details */ }
    }
  }

  async function handle(raw: string) {
    const parsed = parseScannedQr(raw);
    if (parsed.kind === 'trip' || parsed.kind === 'request') {
      setError('');
      setDriver(null);
      setScanning(false);
      if (/[?&]view=1/.test(raw) && onView) onView(parsed.invite);
      else onJoin(parsed.invite);
      return;
    }
    if (parsed.kind === 'driver') {
      setError('');
      setScanning(false);
      await enrichDriver(parsed.driver);
      return;
    }
    setError('Not a MetrePi QR or the link is invalid.');
  }

  async function refreshDriver() {
    if (!driver) return;
    setRefreshing(true);
    try { await enrichDriver(driver); } finally { setRefreshing(false); }
  }

  const docRow = (label: string, url?: string) => url ? (
    <a className="doc-link" href={url} target="_blank" rel="noreferrer">
      <img src={`https://drive.google.com/thumbnail?id=${(url.match(/[-\w]{25,}/) || [''])[0]}&sz=w400`} alt={label} loading="lazy" />
      <span>{label}</span>
    </a>
  ) : null;

  return (
    <div className="screen">
      <div className="card">
        <div className="trip-head">
          <h2>Scan</h2>
          <RefreshButton onRefresh={refreshDriver} refreshing={refreshing} label="Refresh driver details" />
        </div>
        <p className="hint">Scan a passenger ride QR to negotiate, or a driver profile QR to view the driver.</p>
        <div className="scanner-wrap">
          {scanning ? <QrScanner onResult={(r) => void handle(r)} /> : (
            <button type="button" className="btn primary" onClick={() => setScanning(true)}><CameraIcon size={16} /> Open camera</button>
          )}
          {scanning && <button type="button" className="btn ghost" onClick={() => setScanning(false)}>Stop camera</button>}
        </div>
        <label className="field-label" style={{ marginTop: 14 }}>Or paste the shared link</label>
        <div className="field-row single">
          <input value={paste} onChange={(e) => setPaste(e.target.value)} placeholder="https://…/#trip=… or #/driver?d=…" />
          <button type="button" className="btn" onClick={() => void handle(paste)}>Open</button>
        </div>
        {error && <p className="hint error" role="alert">{error}</p>}
      </div>

      {driver && (
        <div className="card driver-view">
          <div className="trip-head">
            <h3>{driver.name}</h3>
            {(driver.approved || driver.status === 'APPROVED') && <span className="badge"><CheckIcon size={12} /> Approved driver</span>}
          </div>
          <div className="fare-rows">
            <div><span>Vehicle</span><b>{driver.vehicleNo || '—'}{driver.vehicleModel ? ` · ${driver.vehicleModel}` : ''}</b></div>
            <div><span>Type</span><b>{driver.vehicleType || 'Auto'}</b></div>
            <div><span>Preferred rate</span><b>₹{money(Number(driver.preferredRate || 0))}/km</b></div>
            {driver.route ? <div><span>Route</span><b>{driver.route}</b></div> : null}
            {driver.mileage ? <div><span>Mileage</span><b>{driver.mileage}</b></div> : null}
            {driver.phone ? <div><span>Phone</span><b>{driver.phone}</b></div> : null}
          </div>
          <div className="doc-grid">
            {docRow('Licence', driver.licenseUrl)}
            {docRow('ID proof', driver.idUrl)}
            {docRow('Vehicle', driver.vehicleUrl)}
            {docRow('Photo', driver.photoUrl)}
          </div>
          <p className="hint">Ask this driver for a ride QR, or paste a ride link above to negotiate a fare now.</p>
        </div>
      )}
    </div>
  );
}
