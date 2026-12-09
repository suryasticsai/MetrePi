import type { NegotiationState } from '../lib/types';

const STEPS = ['Request', 'QR', 'Driver', 'Offer', 'Agreed', 'Trip', 'Done'];

function stepIndex(state: NegotiationState): number {
  switch (state) {
    case 'REQUESTED': return 0;
    case 'QR_GENERATED': return 1;
    case 'DRIVER_JOINED': return 2;
    case 'OFFERED':
    case 'COUNTERED': return 3;
    case 'AGREED': return 4;
    case 'IN_PROGRESS': return 5;
    case 'COMPLETED': return 6;
    default: return 0;
  }
}

/** Horizontal negotiation progress. */
export function Stepper({ state }: { state: NegotiationState }) {
  const idx = stepIndex(state);
  return (
    <div className="stepper" role="list" aria-label="Ride progress">
      {STEPS.map((s, i) => (
        <span key={s} role="listitem" className={i < idx ? 'done' : i === idx ? 'on' : ''}>
          <i>{i + 1}</i>{s}
        </span>
      ))}
    </div>
  );
}
