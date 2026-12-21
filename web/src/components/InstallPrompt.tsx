import { useState } from 'react';
import { XIcon } from './Icons';
import { usePwaInstall } from '../hooks/usePwaInstall';
import { toast } from '../lib/toast';
import { LOGO_SRC } from '../lib/constants';

const KEY = 'mp.installDismissed.v1';
const WEEK = 7 * 24 * 3600_000;

/** Bottom banner offering to install the PWA (hidden once installed). */
export function InstallPrompt() {
  const { canInstall, ios, installed, install } = usePwaInstall();
  const [dismissed, setDismissed] = useState(() => {
    try { return Date.now() - Number(localStorage.getItem(KEY) || 0) < WEEK; } catch { return false; }
  });

  if (installed || dismissed || (!canInstall && !ios)) return null;

  function dismiss() {
    setDismissed(true);
    try { localStorage.setItem(KEY, String(Date.now())); } catch { /* ignore */ }
  }

  return (
    <div className="install-prompt" role="dialog" aria-label="Install MetrePi">
      <img src={LOGO_SRC} alt="" width={30} height={30} className="install-logo" />
      <div className="install-copy">
        <b>Install MetrePi</b>
        <span>{ios ? 'Tap Share, then “Add to Home Screen”.' : 'Faster launch, offline transit and bus reminders.'}</span>
      </div>
      {!ios && (
        <button type="button" className="btn primary small" onClick={async () => {
          const ok = await install();
          if (ok) toast.success('MetrePi installed', 'Open it from your home screen.');
        }}>Install</button>
      )}
      <button type="button" className="icon-btn" aria-label="Dismiss install prompt" onClick={dismiss}><XIcon size={13} /></button>
    </div>
  );
}
