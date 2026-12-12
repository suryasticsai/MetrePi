import { Component, type ReactNode } from 'react';
import { storage } from '../lib/storage';
import { AlertIcon } from './Icons';

interface Props { children: ReactNode }
interface State { error: Error | null }

/**
 * Last-resort guard: a render crash (e.g. a map glitch) shows a recovery
 * card instead of a blank screen, and can reset saved ride state.
 */
export class ErrorBoundary extends Component<Props, State> {
  override state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  override componentDidCatch(error: Error) {
    // Visible in console for debugging; the user sees the recovery card.
    console.error('[MetrePi] render error:', error);
  }

  resetAndReload = () => {
    try {
      storage.setTrip(null);
      storage.setDriverTrip(null);
      storage.setDriverInvite(null);
      localStorage.removeItem('mp2.tab');
    } catch { /* storage unavailable */ }
    window.location.hash = '';
    window.location.reload();
  };

  reload = () => window.location.reload();

  override render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="screen">
        <div className="card" role="alert">
          <h3><AlertIcon size={16} /> Something hiccuped</h3>
          <p className="hint">This screen hit a snag (often a map/GPS glitch). Your account and synced rides are safe on the server.</p>
          <p className="hint coords">{this.state.error.message}</p>
          <div className="row">
            <button type="button" className="btn primary" onClick={this.reload}>Try again</button>
            <button type="button" className="btn ghost" onClick={this.resetAndReload}>Clear saved ride &amp; reload</button>
          </div>
        </div>
      </div>
    );
  }
}
