import { useEffect, useState } from 'react';
import { MapView } from '../components/MapView';
import { NearbyDrivers } from '../components/NearbyDrivers';
import { usePresence } from '../hooks/usePresence';
import { toPresenceMarkers } from '../lib/presence';
import { getUser, isConfigured } from '../lib/api';
import { DEFAULT_CENTER } from '../lib/constants';
import { RadarIcon, UserIcon } from '../components/Icons';
import { livePinHtml } from '../lib/busMap';
import { ServicesNearby } from '../components/ServicesNearby';
import type { LatLng } from '../lib/types';
import type { Tab } from '../components/BottomNav';

interface Props { onNavigate: (t: Tab) => void }

/** Dedicated radar page: live map of everyone + nearby driver cards, or nearby services. */
export function NearbyScreen({ onNavigate }: Props) {
  const { entries, me } = usePresence();
  const [mode, setMode] = useState<'drivers' | 'services'>('drivers');
  const [focus, setFocus] = useState<LatLng | null>(null);
  const [gpsFrom, setGpsFrom] = useState<LatLng | null>(null);
  useEffect(() => {
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(
      (p) => setGpsFrom({ lat: p.coords.latitude, lng: p.coords.longitude }),
      () => { /* distances fall back to presence self-position */ },
      { timeout: 8000 },
    );
  }, []);
  const myId = getUser()?.id;
  const drivers = entries.filter((e) => e.role === 'driver' && e.userId !== myId);
  const passengers = entries.filter((e) => e.role === 'passenger' && e.userId !== myId);
  const center: LatLng = focus ?? (me ? { lat: me.lat, lng: me.lng } : DEFAULT_CENTER);
  const myGps: LatLng | null = gpsFrom ?? (me ? { lat: me.lat, lng: me.lng } : null);

  const segment = (
    <div className="seg" role="tablist" aria-label="Nearby">
      <button type="button" role="tab" aria-selected={mode === 'drivers'} className={mode === 'drivers' ? 'on' : ''} onClick={() => setMode('drivers')}>Drivers</button>
      <button type="button" role="tab" aria-selected={mode === 'services'} className={mode === 'services' ? 'on' : ''} onClick={() => setMode('services')}>Services</button>
    </div>
  );

  function requestDriver(d: { driverId?: string; name: string; vehicleNo?: string }) {
    try { sessionStorage.setItem('mp.targetDriver', JSON.stringify({ driverId: d.driverId, name: d.name, vehicleNo: d.vehicleNo || '' })); } catch { /* ignore */ }
    onNavigate('ride');
  }

  if (!getUser()) {
    return (
      <div className="screen">
        {segment}
        {mode === 'services' ? <ServicesNearby center={myGps} /> : (
          <div className="card">
            <h2><RadarIcon size={18} /> Nearby</h2>
            <p className="hint">Sign in to see live drivers and passengers around you — and to let them see you.</p>
            <button type="button" className="btn primary" onClick={() => onNavigate('account')}><UserIcon size={15} /> Sign in</button>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="screen">
      {segment}
      {mode === 'services' ? <ServicesNearby center={myGps} /> : (
        <>
          <div className="card">
            <div className="trip-head">
              <h2><RadarIcon size={18} /> Nearby right now</h2>
              <span className="pill">{drivers.length} driver{drivers.length === 1 ? '' : 's'} · {passengers.length} passenger{passengers.length === 1 ? '' : 's'}</span>
            </div>
            {!isConfigured() && <p className="hint error">Backend is not configured in this build, so live discovery is unavailable.</p>}
            <p className="hint">Drivers near you, nearest first — distance is from your current GPS. Tap <b>Pin</b> to jump the map below to them.</p>
          </div>

          <NearbyDrivers
            drivers={drivers}
            from={myGps}
            onPin={(d) => setFocus({ lat: d.lat, lng: d.lng })}
            onRequest={requestDriver}
          />

          <div className="card">
            <h3>Live map</h3>
            <MapView controls
              center={center}
              markers={[
              ...(myGps ? [{ id: 'me', lat: myGps.lat, lng: myGps.lng, kind: 'pickup' as const, label: 'You are here', html: livePinHtml(), size: [30, 30] as [number, number], anchor: [15, 15] as [number, number] }] : []),
              ...toPresenceMarkers(entries, { meId: myId, driverActionLabel: 'Request this driver' }),
            ]}
              height={300}
              theme="warm"
              onMarkerAction={(driverId) => {
                const d = entries.find((e) => e.driverId === driverId);
                if (d) requestDriver(d);
              }}
            />
            <p className="hint">Blue pins are drivers, green pins are passengers — updated live as people move.</p>
          </div>
          {drivers.length === 0 && (
            <div className="card">
              <p className="hint">No drivers are broadcasting right now. Keep this page open — pins appear live as drivers come online. You can also book a ride and the radar will search for you.</p>
              <button type="button" className="btn primary" onClick={() => onNavigate('ride')}>Book a ride</button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
