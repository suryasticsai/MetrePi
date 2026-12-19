/* Tiny global "something is being submitted" counter, used by the top progress bar. */

let pending = 0;
const subs = new Set<(n: number) => void>();

function emit() { subs.forEach((fn) => { try { fn(pending); } catch { /* ignore */ } }); }

export function beginBusy(): void { pending++; emit(); }
export function endBusy(): void { pending = Math.max(0, pending - 1); emit(); }
export function busyCount(): number { return pending; }

export function subscribeBusy(fn: (n: number) => void): () => void {
  subs.add(fn);
  fn(pending);
  return () => { subs.delete(fn); };
}
