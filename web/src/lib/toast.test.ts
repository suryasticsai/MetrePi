import { describe, expect, it } from 'vitest';
import { subscribeToast, toast } from './toast';
import type { ToastItem } from './toast';

describe('toast bus', () => {
  it('delivers to every subscriber and stops after unsubscribe', () => {
    const a: ToastItem[] = [];
    const b: ToastItem[] = [];
    const unA = subscribeToast((t) => a.push(t));
    const unB = subscribeToast((t) => b.push(t));

    toast.success('Saved', 'Route 8A tracked');
    expect(a).toHaveLength(1);
    expect(b).toHaveLength(1);
    expect(a[0]).toMatchObject({ kind: 'success', title: 'Saved', msg: 'Route 8A tracked' });

    unA();
    toast.error('Failed');
    expect(a).toHaveLength(1);
    expect(b).toHaveLength(2);
    expect(b[1]).toMatchObject({ kind: 'error', title: 'Failed' });
    unB();
  });

  it('gives each toast a unique id', () => {
    const got: ToastItem[] = [];
    const un = subscribeToast((t) => got.push(t));
    toast.info('one');
    toast.info('two');
    un();
    expect(got[0]?.id).not.toBe(got[1]?.id);
  });
});
