import { useState } from 'react';
import { SOS_NUMBER } from '../lib/constants';
import { shareOrCopy, smsLink } from '../lib/share';
import { AlertIcon } from './Icons';
import { BusyButton } from './ui';

interface Props {
  tripShareUrl?: string;
  tripId?: string;
  emergencyContact?: string;
  onSos?: () => void;
}

/** SOS: call 112 + notify emergency contact with trip share link. */
export function SosButton({ tripShareUrl, tripId, emergencyContact, onSos }: Props) {
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);

  async function trigger() {
    try { navigator.vibrate?.([80, 40, 80]); } catch { /* unsupported */ }
    setBusy(true);
    setProgress(45);
    try {
      onSos?.();
      const body = `MetrePi SOS — I need help. Trip ${tripId ?? ''}. Track: ${tripShareUrl ?? ''}`;
      if (emergencyContact) {
        window.location.href = smsLink(emergencyContact, body);
      }
      // Share sheet gets the message once + the link once (no duplicates).
      await shareOrCopy({ title: 'MetrePi SOS', text: `MetrePi SOS — I need help. Trip ${tripId ?? ''}. Track my trip live (view only):`, url: tripShareUrl ?? '' });
      setProgress(100);
    } finally {
      setTimeout(() => { setBusy(false); setProgress(0); }, 900);
    }
  }

  return (
    <div className="sos">
      <a className="btn sos-call" href={`tel:${SOS_NUMBER}`} onClick={() => onSos?.()}>
        <AlertIcon size={18} /> SOS — call {SOS_NUMBER}
      </a>
      <BusyButton className="sos-share" busy={busy} progress={progress} busyLabel="Alerting contact…" onClick={trigger}>
        Notify emergency contact + share trip
      </BusyButton>
    </div>
  );
}
