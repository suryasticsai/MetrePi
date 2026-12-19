import { useEffect } from 'react';
import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode } from 'react';
import { RefreshIcon, XIcon } from './Icons';
import { beginBusy, endBusy } from '../lib/busy';

interface BusyButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  busy?: boolean;
  progress?: number; // 0-100; undefined = indeterminate while busy
  busyLabel?: string;
  children: ReactNode;
}

/** Button with an internal progressive fill, used for every save/submit action. */
export function BusyButton({ busy, progress, busyLabel, className = '', children, disabled, ...rest }: BusyButtonProps) {
  const pct = progress !== undefined ? Math.max(0, Math.min(100, progress)) : undefined;
  // Feed the app-wide top progress bar while any submission is in flight.
  useEffect(() => {
    if (!busy) return;
    beginBusy();
    return () => endBusy();
  }, [busy]);
  return (
    <button
      type="button"
      className={`btn ${className} ${busy ? 'busy-btn' : ''}`.trim()}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      style={pct !== undefined ? ({ '--p': `${pct}%` } as React.CSSProperties) : undefined}
      {...rest}
    >
      {busy && <span className="spinner" aria-hidden="true" />}
      <span>{busy && busyLabel ? busyLabel : children}</span>
      {busy && <span className={`btn-progress${pct === undefined ? ' indeterminate' : ''}`} style={pct !== undefined ? { width: `${pct}%` } : undefined} aria-hidden="true" />}
    </button>
  );
}

interface ClearInputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'> {
  value: string;
  onChange: (v: string) => void;
  onClear?: () => void;
  wrapClassName?: string;
}

/** Text input with a one-tap clear (×) button, sized to sit inside field rows. */
export function ClearInput({ value, onChange, onClear, wrapClassName = '', ...rest }: ClearInputProps) {
  return (
    <span className={`clear-input ${wrapClassName}`.trim()}>
      <input {...rest} value={value} onChange={(e) => onChange(e.target.value)} />
      {value ? (
        <button
          type="button"
          className="clear-btn"
          aria-label="Clear"
          onClick={() => { onChange(''); onClear?.(); }}
        >
          <XIcon size={13} />
        </button>
      ) : null}
    </span>
  );
}

interface RefreshButtonProps {
  onRefresh: () => void;
  refreshing?: boolean;
  label?: string;
  className?: string;
}

/** Small icon refresh control with a spinning indicator while loading. */
export function RefreshButton({ onRefresh, refreshing = false, label = 'Refresh', className = '' }: RefreshButtonProps) {
  return (
    <button
      type="button"
      className={`icon-btn refresh-btn ${refreshing ? 'spinning' : ''} ${className}`.trim()}
      onClick={onRefresh}
      disabled={refreshing}
      aria-label={label}
      title={label}
    >
      <RefreshIcon size={17} />
    </button>
  );
}
