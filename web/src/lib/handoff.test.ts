import { describe, expect, it } from 'vitest';
import { addHandoff, loadHandoffs, removeHandoff, updateHandoff } from './handoff';

describe('bus-to-auto handoff', () => {
  it('adds, updates and removes a handoff', () => {
    const h = addHandoff({ busRoute: '8A', alight: 'Uppal', finalTo: 'ECIL', radiusM: 1500 });
    expect(loadHandoffs().some((x) => x.id === h.id)).toBe(true);

    updateHandoff(h.id, { stopLat: 17.4, stopLon: 78.5, notified: true });
    const saved = loadHandoffs().find((x) => x.id === h.id);
    expect(saved).toMatchObject({ stopLat: 17.4, stopLon: 78.5, notified: true });

    removeHandoff(h.id);
    expect(loadHandoffs().some((x) => x.id === h.id)).toBe(false);
  });
});
