import { useEffect, useState } from 'react';
import { MapView } from '../components/MapView';
import type { LatLng } from '../lib/types';
import { CarIcon, MapIcon, ScanIcon, UserIcon } from '../components/Icons';
import type { Trip } from '../lib/types';
import { money } from '../lib/fare';

interface Props {
  name?: string;
  history: Trip[];
  onNavigate: (t: Tab) => void;
}

type Tab = 'home' | 'ride' | 'scan' | 'account';

export function HomeScreen({ name, history, onNavigate }: Props) {
  const [me, setMe] = useState<LatLng | null>(null);
  const [meErr, setMeErr] = useState<string | null>(null);
  useEffect(() => {
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(
      (p) => setMe({ lat: p.coords.latitude, lng: p.coords.longitude }),
      () => setMeErr('Enable location for nearby drivers'),
      { timeout: 8000 },
    );
  }, []);

  const actions: Array<{ tab: Tab; title: string; sub: string; Icon: typeof MapIcon }> = [
    { tab: 'ride', title: 'Request a ride', sub: 'Set drop and rate', Icon: MapIcon },
    { tab: 'scan', title: 'Scan QR', sub: 'Join or view', Icon: ScanIcon },
    { tab: 'ride', title: 'Live ride', sub: 'Track and pay', Icon: CarIcon },
    { tab: 'account', title: 'Account', sub: 'Profile and KYC', Icon: UserIcon },
  ];

  return (
    <div className="screen home">
      <section className="hero-home">
        <img className="hero-logo-img" src="./metrepi-logo.png" alt="MetrePi" />
        <h1>{name ? `Hi, ${name.split(' ')[0]}` : 'Your ride, your rate'}</h1>
        <p>Agree a fair per-km fare with a nearby auto driver. No commission. Cash or UPI direct.</p>
        <div className="row">
          <button type="button" className="btn primary" onClick={() => onNavigate('ride')}>Request a ride</button>
          <button type="button" className="btn" onClick={() => onNavigate('scan')}>Scan QR</button>
        </div>
      </section>

      <div className="quick-grid">
        {actions.map(({ tab, title, sub, Icon }, i) => (
          <button key={title + i} type="button" className="quick-card" onClick={() => onNavigate(tab)}>
            <span className="q-ico"><Icon size={20} /></span>
            <span className="q-title">{title}</span>
            <span className="q-sub">{sub}</span>
          </button>
        ))}
      </div>

      <section className="card">
        <h3>Near you</h3>
        <MapView
          center={me ?? { lat: 16.3067, lng: 80.4365 }}
          markers={me ? [{ ...me, kind: 'pickup' as const, label: 'You are here' }] : []}
          height={220}
        />
        <p className="hint" style={{ marginTop: 8 }}>{meErr || (me ? 'Your live location is shown on the map.' : 'Allow location to centre the map on you.')}</p>
        <button type="button" className="btn primary" onClick={() => onNavigate('ride')}>Request a ride here</button>
      </section>

      <section className="card">
        <h3>Recent trips</h3>
        {history.length === 0 ? (
          <p className="hint">No trips yet. Complete a ride to see it here.</p>
        ) : (
          <ul className="trip-list">
            {history.slice(0, 6).map((t) => (
              <li key={t.id}>
                <span>{t.pickup.label} → {t.drop.label}</span>
                <span className="hint">{t.distanceKm.toFixed(1)} km · ₹{money(t.agreedRate ?? t.suggestedRate)}/km</span>
                {t.finalFare && <strong>₹{money(t.finalFare.total)}</strong>}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
