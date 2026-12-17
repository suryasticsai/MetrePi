/* Tiny event-based toast bus: call toast.success('...') from anywhere. */

export type ToastKind = 'success' | 'error' | 'info';

export interface ToastItem {
  id: number;
  kind: ToastKind;
  title: string;
  msg?: string;
}

type Listener = (t: ToastItem) => void;

const listeners = new Set<Listener>();
let seq = 0;

export function subscribeToast(fn: Listener): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

function emit(kind: ToastKind, title: string, msg?: string): number {
  const item: ToastItem = { id: ++seq, kind, title, msg };
  listeners.forEach((fn) => {
    try { fn(item); } catch { /* a broken listener must not break the caller */ }
  });
  return item.id;
}

type Emit = ((kind: ToastKind, title: string, msg?: string) => number) & {
  success: (title: string, msg?: string) => number;
  error: (title: string, msg?: string) => number;
  info: (title: string, msg?: string) => number;
};

export const toast: Emit = Object.assign(emit, {
  success: (title: string, msg?: string) => emit('success', title, msg),
  error: (title: string, msg?: string) => emit('error', title, msg),
  info: (title: string, msg?: string) => emit('info', title, msg),
});

/** Short haptic tap where supported (helps toasts feel physical). */
export function haptic(ms = 8) {
  try { navigator.vibrate?.(ms); } catch { /* unsupported */ }
}
