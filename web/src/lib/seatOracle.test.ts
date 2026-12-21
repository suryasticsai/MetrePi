import { describe, expect, it } from 'vitest';
import { seatOracle } from './seatOracle';
import type { CrowdMap } from './crowd';

const at = (h: number) => new Date(2026, 11, 21, h, 0).getTime();

const map: CrowdMap = {
  TS1: { votes: [
    { route: '8A', occ: 'full', ts: at(18) },
    { route: '8A', occ: 'full', ts: at(18) },
    { route: '8A', occ: 'seats', ts: at(18) },
  ] },
  TS2: { votes: [{ route: '8A', occ: 'seats', ts: at(17) }] },
  TS3: { votes: [{ route: '216', occ: 'full', ts: at(18) }] },
};

describe('seat oracle', () => {
  it('predicts the leading occupancy for a route and hour', () => {
    const p = seatOracle('8A', 18, map);
    expect(p).not.toBeNull();
    expect(p!.occ).toBe('full');
    expect(p!.reports).toBe(4); // three at 18:00 + one neighbouring (half weight)
    expect(p!.confidence).toBeGreaterThan(50);
  });

  it('ignores other routes and distant hours', () => {
    expect(seatOracle('216', 8, map)).toBeNull();
    expect(seatOracle('', 18, map)).toBeNull();
  });

  it('needs at least two reports', () => {
    expect(seatOracle('8A', 3, map)).toBeNull();
  });
});
