import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { RefreshIcon } from './Icons';

interface BusyButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  busy?: boolean;
  progress?: number; // 0-100; undefined = indeterminate while busy
  busyLabel?: string;
  children: ReactNode;
}

/** Button with an internal progressive fill, used for every save/submit action. */
export function BusyButton({ busy, progress, busyLabel, className = '', children, disabled, ...rest }: BusyButtonProps) {
  const pct = progress !== undefined ? Math.max(0, Math.min(100, progress)) : undefined;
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
