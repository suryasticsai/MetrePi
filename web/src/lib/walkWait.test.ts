import { describe, expect, it } from 'vitest';
import { walkVsWait } from './walkWait';

describe('walk vs wait', () => {
  it('returns null without a moving bus', () => {
    expect(walkVsWait(500, 0)).toBeNull();
    expect(walkVsWait(0, 20)).toBeNull();
  });

  it('suggests walking when the bus is far and slow', () => {
    const r = walkVsWait(2000, 10);
    expect(r).not.toBeNull();
    expect(r!.verdict).toBe('walk');
    expect(r!.savedMins).toBeGreaterThan(1);
    expect(r!.walkM).toBeGreaterThan(0);
  });

  it('suggests waiting when the bus is close and fast', () => {
    const r = walkVsWait(300, 25);
    expect(r!.verdict).toBe('wait');
    expect(r!.waitMins).toBeLessThan(r!.meetMins + 1);
  });
});
