import { useEffect, useRef, useState } from 'react';
import { currentLocation, geocode, reverseGeocode, shortenAddress } from '../lib/geocode';
import type { Place } from '../lib/types';
import { PinIcon } from './Icons';

interface Props {
  label: string;
  value: Place | null;
  onChange: (p: Place | null) => void;
  placeholder?: string;
  allowGps?: boolean;
}

/** Free-text place search (Nominatim) + GPS + manual coordinate entry. */
export function LocationField({ label, value, onChange, placeholder, allowGps }: Props) {
  const [text, setText] = useState(value?.label ?? '');
  const [results, setResults] = useState<Place[]>([]);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const acRef = useRef<AbortController | null>(null);
  const skipSearchRef = useRef(false);

  useEffect(() => {
    setText(value ? shortenAddress(value.label) : '');
  }, [value]);

  // debounce search
  useEffect(() => {
    if (skipSearchRef.current) {
      skipSearchRef.current = false;
      return;
    }
    const q = text.trim();
    if (q.length < 3) {
      setResults([]);
      return;
    }
    const t = setTimeout(async () => {
      acRef.current?.abort();
      const ac = new AbortController();
      acRef.current = ac;
      setBusy(true);
      try {
        const r = await geocode(q, ac.signal);
        setResults(r);
        setOpen(true);
      } catch {
        /* aborted */
      } finally {
        setBusy(false);
      }
    }, 450);
    return () => clearTimeout(t);
  }, [text]);

  async function useGps() {
    setMsg(null);
    setBusy(true);
    try {
      const loc = await currentLocation();
      const label = await reverseGeocode(loc.lat, loc.lng);
      skipSearchRef.current = true;
      onChange({ lat: loc.lat, lng: loc.lng, label });
      setText(label);
      setResults([]);
      setOpen(false);
    } catch (e) {
      setMsg(e instanceof Error ? `Location failed: ${e.message}` : 'Location failed');
    } finally {
      setBusy(false);
    }
  }

  function pick(p: Place) {
    skipSearchRef.current = true;
    onChange(p);
    setText(p.label);
    setResults([]);
    setOpen(false);
  }

  return (
    <div className="field">
      <label className="field-label">{label}</label>
      <div className="field-row single">
        <input
          type="text"
          value={text}
          placeholder={placeholder ?? 'Search place, or tap map'}
          onChange={(e) => {
            setText(e.target.value);
            // clear selection if user edits
            if (value) onChange(null);
          }}
          onFocus={() => results.length && setOpen(true)}
        />
        {allowGps && (
          <button type="button" className="btn icon" onClick={useGps} title="Use my location" aria-label="Use my location">
            <PinIcon size={18} />
          </button>
        )}
      </div>
      {busy && <span className="hint">Searching…</span>}
      {msg && <span className="hint error">{msg}</span>}
      {open && results.length > 0 && (
        <ul className="suggest">
          {results.map((r, i) => (
            <li key={`${r.lat},${r.lng},${i}`}>
              <button type="button" onClick={() => pick(r)}>{r.label}</button>
            </li>
          ))}
        </ul>
      )}
      {value && (
        <button
          type="button"
          className="hint coords coords-copy"
          title="Copy coordinates"
          onClick={() => { void navigator.clipboard?.writeText(`${value.lat.toFixed(6)}, ${value.lng.toFixed(6)}`); }}
        >
          <PinIcon size={12} /> {value.lat.toFixed(5)}, {value.lng.toFixed(5)} <span aria-hidden="true">· tap to copy</span>
        </button>
      )}
    </div>
  );
}
