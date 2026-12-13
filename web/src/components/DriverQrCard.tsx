import { useMemo, useState } from 'react';
import type { DriverRecord } from '../lib/api';
import { makeCompactLink } from '../lib/sharelink';
import { shareOrCopy } from '../lib/share';
import { money } from '../lib/fare';
import { QrPanel } from './QrPanel';
import { BusyButton } from './ui';
import { CheckIcon } from './Icons';

interface Props { driver: DriverRecord }

/** Shareable driver profile QR. Opens from any phone camera with the full profile. */
export function DriverQrCard({ driver }: Props) {
  const [shared, setShared] = useState(false);
  const approved = driver.status === 'APPROVED';

  // Lean QR payload: document URLs + ID numbers are fetched live via
  // getPublicDriver when online (and shouldn't be broadcast in a QR anyway),
  // which keeps the code small and scannable.
  const link = useMemo(() => makeCompactLink('driver', {
    kind: 'driver',
    driverId: driver.id,
    name: driver.name,
    vehicleNo: driver.vehicleNo,
    vehicleModel: driver.vehicleModel || '',
    vehicleType: driver.vehicleType || 'Auto',
    licenseNo: driver.licenseNo || driver.licenceNo || '',
    route: driver.route || '',
    mileage: driver.mileage || '',
    preferredRate: driver.preferredRate || 0,
    status: driver.status,
    approved,
  }), [driver, approved]);

  async function share() {
    await shareOrCopy({ title: 'MetrePi driver', text: `${driver.name} · ${driver.vehicleNo} · ₹${money(Number(driver.preferredRate || 12))}/km`, url: link });
    setShared(true);
    setTimeout(() => setShared(false), 2000);
  }

  return (
    <div className="card driver-qr-card">
      <h3>Driver profile QR</h3>
      <p className="hint">Anyone can scan this with a phone camera to view your vehicle, rate and documents{approved ? '' : ' (documents become public after admin approval)'}.</p>
      <QrPanel value={link} caption={`${driver.name} · ${driver.vehicleNo} · ₹${money(Number(driver.preferredRate || 12))}/km`} size={200} />
      <div className="row">
        <BusyButton onClick={share}>{shared ? 'Link copied' : 'Share driver link'}</BusyButton>
        {approved && <span className="badge"><CheckIcon size={12} /> Approved</span>}
      </div>
    </div>
  );
}
