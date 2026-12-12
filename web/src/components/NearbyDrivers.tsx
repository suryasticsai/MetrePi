import type { PresenceEntry } from '../lib/api';
import { haversineKm } from '../lib/geo';
import { money } from '../lib/fare';
import { initials } from '../lib/chat';
import { PinIcon, CarIcon } from './Icons';
import type { LatLng } from '../lib/types';

interface Props {
  drivers: PresenceEntry[];
  /** User's current location for pin distances (optional). */
  from?: LatLng | null;
  onPin: (entry: PresenceEntry) => void;
  onRequest: (entry: PresenceEntry) => void;
}

/** Nearby driver cards: photo · name · vehicle · distance · pin · request. */
export function NearbyDrivers({ drivers, from, onPin, onRequest }: Props) {
  if (drivers.length === 0) return null;
  const sorted = drivers
    .map((d) => ({ d, km: from ? haversineKm(from, d) : null }))
    .sort((a, b) => (a.km ?? 999) - (b.km ?? 999));

  return (
    <section className="card">
      <h3><CarIcon size={16} /> Nearby drivers <span className="hint">({drivers.length} live now)</span></h3>
      <p className="hint">Tap the pin to jump the map to them, or send a request — they'll see your pickup, drop and fare before accepting.</p>
      <div style={{ display: 'grid', gap: 8 }}>
        {sorted.map(({ d, km }) => (
          <div key={d.driverId || d.userId} className="nearby-card">
            {d.photoUrl ? (
              <img className="nearby-av" src={`https://drive.google.com/thumbnail?id=${(d.photoUrl.match(/[-\w]{25,}/) || [''])[0]}&sz=w200`} alt={d.name} loading="lazy" />
            ) : (
              <span className="nearby-av" aria-hidden="true">{initials(d.name)}</span>
            )}
            <div className="nearby-main">
              <b>{d.name}</b>
              <div className="hint" style={{ margin: 0 }}>
                {d.vehicleNo || 'Vehicle'}{d.vehicleType ? ` · ${d.vehicleType}` : ''}
                {d.preferredRate ? ` · ₹${money(Number(d.preferredRate))}/km` : ''}
              </div>
              <div className="hint" style={{ margin: 0 }}>
                <PinIcon size={11} /> {km !== null ? `${km.toFixed(1)} km from your GPS` : 'nearby right now'}
                <span className="coords"> · {d.lat.toFixed(4)}, {d.lng.toFixed(4)}</span>
              </div>
            </div>
            <div className="nearby-actions">
              <button type="button" className="btn ghost small" onClick={() => onPin(d)} aria-label={`Pin ${d.name} on map`}><PinIcon size={13} /> Pin</button>
              <button type="button" className="btn primary small" onClick={() => onRequest(d)}>Send request</button>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
