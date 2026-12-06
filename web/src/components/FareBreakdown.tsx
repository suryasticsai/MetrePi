import { money } from '../lib/fare';
import type { FareBreakdown } from '../lib/types';

export function FareBreakdownView({ fare }: { fare: FareBreakdown }) {
  return (
    <div className="fare-breakdown" aria-label="Fare breakdown">
      <h3>Fare breakdown</h3>
      <table>
        <tbody>
          <tr><td>Road distance</td><td>{fare.distanceKm.toFixed(2)} km</td></tr>
          <tr><td>Agreed per-km rate</td><td>₹{money(fare.agreedRate)}/km{fare.rateClamped ? ' (clamped)' : ''}</td></tr>
          <tr><td>Distance fare</td><td>₹{money(fare.distanceFare)}</td></tr>
          <tr><td>Base fare</td><td>₹{money(fare.baseFare)}</td></tr>
          <tr><td>Night surcharge</td><td>{fare.nightApplied ? `₹${money(fare.nightSurcharge)}` : '—'}</td></tr>
          <tr className="total"><td><strong>Final fare</strong></td><td><strong>₹{money(fare.total)}</strong></td></tr>
        </tbody>
      </table>
      <p className="hint">
        final = base + (km × rate) + night. Both sides see the same fare. Payment is cash or UPI
        directly to the driver — MetrePi never touches money.
      </p>
    </div>
  );
}
