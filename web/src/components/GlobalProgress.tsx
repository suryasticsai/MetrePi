import { useEffect, useState } from 'react';
import { subscribeBusy } from '../lib/busy';

/** Thin animated bar at the very top while any submission is in flight. */
export function GlobalProgress() {
  const [pending, setPending] = useState(0);
  useEffect(() => subscribeBusy(setPending), []);
  if (pending <= 0) return null;
  return (
    <div className="global-progress" role="progressbar" aria-label="Saving">
      <i />
    </div>
  );
}
