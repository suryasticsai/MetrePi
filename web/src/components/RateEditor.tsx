import { useEffect, useState } from 'react';
import { storage } from '../lib/storage';
import { clampRate, money } from '../lib/fare';
import { DEFAULT_FARE_CONFIG } from '../lib/constants';
import { BusyButton } from './ui';
import { WalletIcon } from './Icons';

interface Props {
  /** Persist to backend when signed in; resolve with a user-facing note. */
  onSave?: (rate: number) => Promise<string>;
  label?: string;
}

/** Editable preferred price per km, saved locally and to the backend when signed in. */
export function RateEditor({ onSave, label = 'Your price per km' }: Props) {
  const [rate, setRate] = useState<string>(String(storage.getPreferredRate()));
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [note, setNote] = useState<string | null>(null);
  const cfg = DEFAULT_FARE_CONFIG;

  useEffect(() => {
    setRate(String(storage.getPreferredRate()));
  }, []);

  async function save() {
    const value = clampRate(Number(rate) || cfg.suggestedMinRate, cfg);
    setBusy(true);
    setProgress(35);
    setNote(null);
    try {
      storage.setPreferredRate(value);
      setRate(String(value));
      setProgress(70);
      const msg = onSave ? await onSave(value) : 'Saved on this device.';
      setProgress(100);
      setNote(msg);
    } catch (e) {
      setNote(e instanceof Error ? e.message : 'Could not save rate');
    } finally {
      setBusy(false);
      setTimeout(() => setProgress(0), 700);
    }
  }

  return (
    <div className="rate-editor">
      <label className="field-label"><WalletIcon size={13} /> {label} · ₹{money(cfg.rateFloor)}–₹{money(cfg.rateCeiling)}/km</label>
      <div className="rate-adjust">
        <button type="button" className="adj-btn" aria-label="Decrease rate" onClick={() => setRate(String(Math.max(cfg.rateFloor, +(Number(rate) - 0.5).toFixed(1))))}>−</button>
        <div className="rate-mid">
          <div className="rate-big">₹{money(Number(rate) || 0)}<small>/km</small></div>
          <input
            type="range"
            min={cfg.rateFloor}
            max={cfg.rateCeiling}
            step={0.5}
            value={Math.min(cfg.rateCeiling, Math.max(cfg.rateFloor, Number(rate) || cfg.suggestedMinRate))}
            onChange={(e) => setRate(e.target.value)}
            aria-label="Preferred per-km rate"
          />
          <div className="rate-scale"><span>₹{money(cfg.rateFloor)}</span><span>₹{money(cfg.rateCeiling)}</span></div>
        </div>
        <button type="button" className="adj-btn" aria-label="Increase rate" onClick={() => setRate(String(Math.min(cfg.rateCeiling, +(Number(rate) + 0.5).toFixed(1))))}>+</button>
      </div>
      <div className="field-row single">
        <input type="number" inputMode="decimal" step="0.5" value={rate} onChange={(e) => setRate(e.target.value)} aria-label="Preferred rate value" />
        <BusyButton className="primary" busy={busy} progress={progress} busyLabel="Saving rate…" onClick={save}>Save rate</BusyButton>
      </div>
      {note && <p className="hint" role="status">{note}</p>}
    </div>
  );
}
