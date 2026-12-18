import { describe, expect, it } from 'vitest';
import { recommendMode } from './modeAI';

const base = { hour: 10, busLegs: 1, totalMins: 30, walkMins: 5, hasRoute: true };

describe('recommendMode', () => {
  it('picks auto when no bus route exists', () => {
    expect(recommendMode({ ...base, hasRoute: false }).mode).toBe('auto');
    expect(recommendMode({ ...base, busLegs: 0 }).mode).toBe('auto');
  });

  it('picks auto late at night', () => {
    expect(recommendMode({ ...base, hour: 23 }).mode).toBe('auto');
    expect(recommendMode({ ...base, hour: 4 }).mode).toBe('auto');
  });

  it('suggests bus + auto when the walk or ride is long', () => {
    expect(recommendMode({ ...base, walkMins: 14 }).mode).toBe('both');
    expect(recommendMode({ ...base, totalMins: 70 }).mode).toBe('both');
  });

  it('keeps it simple for short trips', () => {
    expect(recommendMode({ ...base, totalMins: 12 }).mode).toBe('bus');
  });

  it('explains a faster-than-usual commute', () => {
    const a = recommendMode({ ...base, savedAvgMins: 45, totalMins: 30 });
    expect(a.why.join(' ')).toMatch(/faster than your usual/);
  });
});
