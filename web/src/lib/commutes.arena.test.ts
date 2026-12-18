import { describe, expect, it } from 'vitest';
import { matchCommute, recordCommuteResult, saveCommute, weekStats } from './commutes';

describe('commute arena', () => {
  it('matches a saved commute and records a best time', () => {
    const c = saveCommute({ from: 'Charminar', to: 'Uppal', vias: [] });
    const found = matchCommute('Charminar', 'Uppal');
    expect(found?.id).toBe(c.id);

    const first = recordCommuteResult(c.id, 40);
    expect(first?.isFirst).toBe(true);

    const better = recordCommuteResult(c.id, 33);
    expect(better?.isBest).toBe(true);
    expect(better?.delta).toBeLessThan(0);

    const worse = recordCommuteResult(c.id, 38);
    expect(worse?.isBest).toBe(false);
    expect(worse?.delta).toBeGreaterThan(0);

    const stats = weekStats(worse!.commute);
    expect(stats.runs).toBe(3);
    expect(stats.bestMins).toBe(33);
  });
});
