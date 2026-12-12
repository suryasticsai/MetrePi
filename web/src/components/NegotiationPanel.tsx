import { useEffect, useState } from 'react';
import { canAccept, canCounter, roundsRemaining } from '../lib/negotiation';
import { money } from '../lib/fare';
import { ClockIcon } from './Icons';
import { BusyButton } from './ui';
import type { Negotiation, NegotiationEvent, OfferActor } from '../lib/types';

interface Props {
  negotiation: Negotiation;
  actor: OfferActor;
  /** Apply a negotiation event (already clamped upstream). */
  onEvent: (e: NegotiationEvent) => void;
  rateFloor: number;
  rateCeiling: number;
  /** Disable manual controls (e.g. when driving a local demo). */
  disabled?: boolean;
  /** Starting rate for a first offer (no offers yet). */
  suggestedRate?: number;
}

/** README: 60s per offer. Re-render countdown. */
function useCountdown(expiresAt?: number): number {
  const [, force] = useState(0);
  useEffect(() => {
    if (!expiresAt) return;
    const t = setInterval(() => force((n) => n + 1), 500);
    return () => clearInterval(t);
  }, [expiresAt]);
  if (!expiresAt) return 0;
  return Math.max(0, Math.round((expiresAt - Date.now()) / 1000));
}

export function NegotiationPanel({ negotiation, actor, onEvent, rateFloor, rateCeiling, disabled, suggestedRate }: Props) {
  const { state, currentOffer, offers } = negotiation;
  const [counterRate, setCounterRate] = useState<string>('');
  const [busyAction, setBusyAction] = useState<'accept' | 'counter' | 'cancel' | ''>('');
  const secondsLeft = useCountdown(currentOffer?.expiresAt);

  // Clear the busy fill as soon as the negotiation state moves on.
  useEffect(() => { setBusyAction(''); }, [state, currentOffer?.id]);

  function fire(action: 'accept' | 'counter' | 'cancel', e: NegotiationEvent) {
    setBusyAction(action);
    onEvent(e);
    setTimeout(() => setBusyAction(''), 1200);
  }

  // Pre-fill counter field with a nudge from the other side's offer.
  useEffect(() => {
    if (currentOffer && currentOffer.actor !== actor) {
      setCounterRate((currentOffer.perKmRate + (actor === 'driver' ? 1 : -1)).toFixed(0));
    }
  }, [currentOffer, actor]);

  // Auto-expire a stale offer when the countdown hits zero.
  useEffect(() => {
    if (!currentOffer) return;
    if ((state === 'OFFERED' || state === 'COUNTERED') && Date.now() >= currentOffer.expiresAt) {
      onEvent({ type: 'EXPIRE_OFFER' });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [secondsLeft, currentOffer, state]);

  const acceptOk = canAccept(negotiation, actor);
  const counterOk = canCounter(negotiation, actor);
  const isMyTurnToRespond = currentOffer?.actor !== actor;
  const myCounter = Number(counterRate);
  const myCounterValid = Number.isFinite(myCounter) && myCounter >= rateFloor && myCounter <= rateCeiling;

  return (
    <div className="card negotiation">
      <div className="neg-head">
        <span className={`badge state-${state.toLowerCase()}`}>{state}</span>
        <span className="hint">Rounds left: {roundsRemaining(negotiation)} / {3} · offers: {offers.length}</span>
      </div>

      {currentOffer && (
        <div className="current-offer">
          <p>
            {currentOffer.actor === actor ? 'You offered' : `${currentOffer.actor} offered`}{' '}
            <strong>₹{money(currentOffer.perKmRate)}/km</strong>
          </p>
          {(state === 'OFFERED' || state === 'COUNTERED') && (
            <p className="hint" aria-live="polite"><ClockIcon size={13} /> {secondsLeft}s to respond</p>
          )}
        </div>
      )}

      {(state === 'OFFERED' || state === 'COUNTERED') && isMyTurnToRespond && (
        <div className="neg-actions">
          <BusyButton className="primary" busy={busyAction === 'accept'} busyLabel="Accepting…" disabled={disabled || !acceptOk} onClick={() => fire('accept', { type: 'ACCEPT', actor })}>
            Accept ₹{money(currentOffer?.perKmRate ?? 0)}/km
          </BusyButton>

          {counterOk && (
            <>
              <div className="saved-chips" aria-label="Quick counter shortcuts">
                {currentOffer && (
                  <>
                    <button type="button" className="saved-chip" onClick={() => setCounterRate(String(((currentOffer.perKmRate + (offers[offers.length - 2]?.perKmRate ?? currentOffer.perKmRate)) / 2).toFixed(1)))}>Meet in the middle</button>
                    <button type="button" className="saved-chip" onClick={() => setCounterRate(String(Math.max(rateFloor, currentOffer.perKmRate - 1).toFixed(1)))}>-₹1</button>
                    <button type="button" className="saved-chip" onClick={() => setCounterRate(String(Math.min(rateCeiling, currentOffer.perKmRate + 1).toFixed(1)))}>+₹1</button>
                  </>
                )}
              </div>
              <div className="counter-row">
                <label className="rate-label">
                  Counter ₹/km ({rateFloor}–{rateCeiling})
                  <input
                    type="number"
                    inputMode="decimal"
                    min={rateFloor}
                    max={rateCeiling}
                    step={0.5}
                    value={counterRate}
                    disabled={disabled}
                    onChange={(e) => setCounterRate(e.target.value)}
                  />
                </label>
                <BusyButton busy={busyAction === 'counter'} busyLabel="Countering…" disabled={disabled || !myCounterValid} onClick={() => fire('counter', { type: 'COUNTER', actor, perKmRate: myCounter })}>
                  Counter-offer
                </BusyButton>
              </div>
            </>
          )}
        </div>
      )}

      {(state === 'OFFERED' || state === 'COUNTERED') && !isMyTurnToRespond && (
        <p className="hint">Waiting for {actor === 'passenger' ? 'driver' : 'passenger'} to respond…</p>
      )}

      {state === 'DRIVER_JOINED' && (
        <div className="neg-actions">
          <p className="hint">No offer yet — {actor === 'driver' ? 'send your per-km price to start the negotiation' : 'send your per-km offer to the driver'}.</p>
          <div className="counter-row">
            <label className="rate-label">
              {actor === 'driver' ? 'Your price' : 'Your offer'} ₹/km ({rateFloor}–{rateCeiling})
              <input
                type="number"
                inputMode="decimal"
                min={rateFloor}
                max={rateCeiling}
                step={0.5}
                value={counterRate || (suggestedRate ? String(suggestedRate) : '')}
                disabled={disabled}
                onChange={(e) => setCounterRate(e.target.value)}
                placeholder={suggestedRate ? String(suggestedRate) : 'e.g. 14'}
              />
            </label>
            <BusyButton
              className="primary"
              busy={busyAction === 'counter'}
              busyLabel="Sending…"
              disabled={disabled || !(Number(counterRate || suggestedRate) >= rateFloor && Number(counterRate || suggestedRate) <= rateCeiling)}
              onClick={() => fire('counter', { type: 'OFFER', actor, perKmRate: Number(counterRate || suggestedRate) })}
            >
              Send offer
            </BusyButton>
          </div>
        </div>
      )}

      {state !== 'COMPLETED' && state !== 'CANCELLED' && state !== 'EXPIRED' && (
        <BusyButton className="danger" busy={busyAction === 'cancel'} busyLabel={actor === 'driver' ? 'Declining…' : 'Cancelling…'} disabled={disabled} onClick={() => fire('cancel', { type: 'CANCEL' })}>
          {actor === 'driver' && state !== 'AGREED' && state !== 'IN_PROGRESS' ? 'Decline this ride' : 'Cancel ride'}
        </BusyButton>
      )}

      {state === 'EXPIRED' && <p className="hint error">Negotiation expired. Start a new ride.</p>}
      {state === 'CANCELLED' && <p className="hint error">Ride cancelled.</p>}
    </div>
  );
}
