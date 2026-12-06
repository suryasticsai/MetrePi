import { useEffect, useState } from 'react';
import { PassengerScreen } from './screens/PassengerScreen';
import { DriverScreen } from './screens/DriverScreen';
import { APP_NAME, APP_TAGLINE, DEFAULT_FARE_CONFIG } from './lib/constants';
import { money } from './lib/fare';
import { storage } from './lib/storage';
import type { Role, Trip } from './lib/types';

export function App() {
  // A shared trip link (#trip=…) means "I'm a driver joining" → default to driver.
  const initialRole: Role = typeof window !== 'undefined' && window.location.hash.includes('trip=') ? 'driver' : 'passenger';
  const [role, setRole] = useState<Role>(initialRole);
  const [history, setHistory] = useState<Trip[]>([]);
  const config = storage.getFareConfig(DEFAULT_FARE_CONFIG);

  useEffect(() => {
    setHistory(storage.getHistory());
  }, []);

  // record completed trips
  useEffect(() => {
    const t = storage.getTrip();
    if (t?.negotiation.state === 'COMPLETED' && t.finalFare) {
      // avoid duplicate pushes
      const hist = storage.getHistory();
      if (!hist.some((h) => h.id === t.id)) {
        storage.pushHistory(t);
        setHistory(storage.getHistory());
      }
    }
  });

  return (
    <div className="app">
      <header className="app-header">
        <div className="brand">
          <span className="logo">🛺⚖️</span>
          <div>
            <h1>{APP_NAME}</h1>
            <p className="tagline">{APP_TAGLINE}</p>
          </div>
        </div>
        <nav className="role-switch" aria-label="Choose role">
          <button type="button" className={role === 'passenger' ? 'on' : ''} onClick={() => setRole('passenger')}>Passenger</button>
          <button type="button" className={role === 'driver' ? 'on' : ''} onClick={() => setRole('driver')}>Driver</button>
        </nav>
      </header>

      <main>{role === 'passenger' ? <PassengerScreen /> : <DriverScreen />}</main>

      <section className="card history" aria-label="Trip history">
        <h3>Trip history (this device)</h3>
        {history.length === 0 ? (
          <p className="hint">No trips yet.</p>
        ) : (
          <ul>
            {history.slice(0, 8).map((t) => (
              <li key={t.id}>
                <span>{t.pickup.label} → {t.drop.label}</span>
                <span className="hint">{t.distanceKm.toFixed(1)} km · ₹{money(t.agreedRate ?? t.suggestedRate)}/km</span>
                {t.finalFare && <strong>₹{money(t.finalFare.total)}</strong>}
              </li>
            ))}
          </ul>
        )}
      </section>

      <footer className="app-footer">
        <p>
          <strong>{APP_NAME}</strong> · commission-free fare agreement · cash/UPI direct · no money held by {APP_NAME}.
        </p>
        <p className="hint">
          Base ₹{money(config.baseFare)} · rate clamp ₹{money(config.rateFloor)}–₹{money(config.rateCeiling)}/km ·
          night surcharge ₹{money(config.nightSurcharge)} · {MAX_ROUNDS_TEXT}
        </p>
        <p className="hint">
          Distance via public OSRM + OpenStreetMap; realtime via PeerJS P2P; github.io static hosting. See project README
          for legal &amp; privacy notes. Not legal advice.
        </p>
        <p className="hint"><a href="https://github.com/suryasticsai/MetrePi" target="_blank" rel="noreferrer">Source on GitHub</a></p>
      </footer>
    </div>
  );
}

const MAX_ROUNDS_TEXT = 'max 3 rounds · 60s/offer · QR 5-min TTL';
