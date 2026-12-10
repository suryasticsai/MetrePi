import { useState } from 'react';
import { QrScanner } from '../components/QrScanner';
import { CameraIcon } from '../components/Icons';
import { parseInvite } from '../lib/qr';
import type { TripInvite } from '../lib/types';

interface Props { onJoin: (invite: TripInvite) => void }

/** Scan a MetrePi QR (or paste the link) to open a shared ride. */
export function ScanScreen({ onJoin }: Props) {
  const [scanning, setScanning] = useState(false);
  const [paste, setPaste] = useState('');
  const [error, setError] = useState('');

  function handle(raw: string) {
    const inv = parseInvite(raw);
    if (!inv) { setError('Not a MetrePi QR or the link is invalid.'); return; }
    setError('');
    setScanning(false);
    onJoin(inv);
  }

  return (
    <div className="screen">
      <div className="card">
        <h2>Scan</h2>
        <p className="hint">Scan a passenger ride QR or a driver profile QR.</p>
        <div className="scanner-wrap">
          {scanning ? <QrScanner onResult={handle} /> : (
            <button type="button" className="btn primary" onClick={() => setScanning(true)}><CameraIcon size={16} /> Open camera</button>
          )}
          {scanning && <button type="button" className="btn ghost" onClick={() => setScanning(false)}>Stop camera</button>}
        </div>
        <label className="field-label" style={{ marginTop: 14 }}>Or paste the shared link</label>
        <div className="field-row">
          <input value={paste} onChange={(e) => setPaste(e.target.value)} placeholder="https://…/#trip=…" />
          <button type="button" className="btn" onClick={() => handle(paste)}>Open</button>
        </div>
        {error && <p className="hint error" role="alert">{error}</p>}
      </div>
    </div>
  );
}
