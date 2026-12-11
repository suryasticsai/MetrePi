import { SOS_NUMBER } from '../lib/constants';
import { shareOrCopy, smsLink } from '../lib/share';
import { AlertIcon } from './Icons';

interface Props {
  tripShareUrl?: string;
  tripId?: string;
  emergencyContact?: string;
  onSos?: () => void;
}

/** SOS: call 112 + notify emergency contact with trip share link. */
export function SosButton({ tripShareUrl, tripId, emergencyContact, onSos }: Props) {
  async function trigger() {
    onSos?.();
    const body = `MetrePi SOS — I need help. Trip ${tripId ?? ''}. Track: ${tripShareUrl ?? ''}`;
    // Best-effort notify contact
    if (emergencyContact) {
      window.location.href = smsLink(emergencyContact, body);
    }
    // Share link copy as fallback
    await shareOrCopy({ title: 'MetrePi SOS', text: body, url: tripShareUrl ?? '' });
  }

  return (
    <div className="sos">
      <a className="btn sos-call" href={`tel:${SOS_NUMBER}`} onClick={() => onSos?.()}>
        <AlertIcon size={18} /> SOS — call {SOS_NUMBER}
      </a>
      <button type="button" className="btn sos-share" onClick={trigger}>
        Notify emergency contact + share trip
      </button>
    </div>
  );
}
