import { describe, expect, it } from 'vitest';
import { crowdRouteOf, loadCrowd, occupancyOf, routeSuggestions, suggestRoute, todaySummary, voteOccupancy } from './crowd';

describe('crowd reports', () => {
  it('keeps the most suggested route', () => {
    suggestRoute('TS01TEST', '8A');
    suggestRoute('TS01TEST', '8A');
    let all = suggestRoute('TS01TEST', '216');
    expect(crowdRouteOf('TS01TEST', all)).toBe('8A');
    expect(routeSuggestions('TS01TEST', all)[0]).toEqual({ route: '8A', votes: 2 });
    all = suggestRoute('TS01TEST', '216');
    expect(routeSuggestions('TS01TEST', all)).toContainEqual({ route: '216', votes: 2 });
  });

  it('records occupancy votes', () => {
    voteOccupancy('TS02TEST', 'seats');
    expect(occupancyOf('TS02TEST')).toBe('seats');
    voteOccupancy('TS02TEST', 'full');
    expect(occupancyOf('TS02TEST')).toBe('full');
  });

  it('summarises today\'s reports', () => {
    suggestRoute('TS04TEST', '10H');
    voteOccupancy('TS04TEST', 'busy');
    const s = todaySummary(loadCrowd());
    expect(s.routeReports).toBeGreaterThan(0);
    expect(s.occReports).toBeGreaterThan(0);
    expect(s.byOcc.busy).toBeGreaterThan(0);
  });

  it('ignores empty suggestions', () => {
    const before = JSON.stringify(loadCrowd());
    suggestRoute('TS03TEST', '   ');
    expect(JSON.stringify(loadCrowd())).toBe(before);
  });
});
