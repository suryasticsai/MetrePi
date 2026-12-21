import { describe, expect, it } from 'vitest';
import { applyBusField, bestRouteOf, rememberedRouteOf, busTypeOf, crowdRouteOf, loadCrowd, occupancyBreakdown, occupancyLast, occupancyOf, routeSuggestions, suggestRoute, todaySummary, voteBusType, voteOccupancy } from './crowd';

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

  it('weights agreement by reputation and driver confirmations', () => {
    const now = Date.now();
    const all = {
      TS05TEST: { votes: [
        { id: 'a', occ: 'full' as const, ts: now, weight: 1 },
        { id: 'b', occ: 'full' as const, ts: now, weight: 1 },
        { id: 'c', occ: 'seats' as const, ts: now, weight: 0.5 },
      ] },
      TS06TEST: { votes: [
        { id: 'd', occ: 'seats' as const, ts: now, role: 'driver' as const },
        { id: 'e', occ: 'busy' as const, ts: now, weight: 1 },
      ] },
    };
    const bd = occupancyBreakdown('TS05TEST', all);
    expect(bd.leader).toBe('full');
    expect(bd.confidence).toBe(80); // 2 / 2.5
    expect(bd.percentile).toBeDefined();
    // a driver confirmation weighs 2.5, so it leads even 1 vs 1
    expect(occupancyBreakdown('TS06TEST', all).leader).toBe('seats');
  });

  it('records bus type and the last occupancy update', () => {
    voteBusType('TS08TEST', 'metro-express');
    expect(busTypeOf('TS08TEST')).toBe('metro-express');
    voteOccupancy('TS08TEST', 'busy', { pos: { lat: 17.385, lon: 78.4867 } });
    const last = occupancyLast('TS08TEST');
    expect(last.votes).toBeGreaterThan(0);
    expect(last.at).toBeGreaterThan(0);
  });

  it('applies inline bus-tile fields', () => {
    const r = applyBusField('TS09TEST', 'route', '8A');
    expect(r.ok).toBe(true);
    expect(crowdRouteOf('TS09TEST', r.crowd)).toBe('8A');
    expect(applyBusField('TS09TEST', 'occ', 'full').ok).toBe(true);
    expect(occupancyOf('TS09TEST')).toBe('full');
    expect(applyBusField('TS09TEST', 'occ', 'none').ok).toBe(false);
    expect(applyBusField('TS09TEST', 'type', 'metro-deluxe').ok).toBe(true);
    expect(busTypeOf('TS09TEST')).toBe('metro-deluxe');
  });

  it('remembers your route suggestion even without votes', () => {
    suggestRoute('TS10TEST', '253');
    expect(rememberedRouteOf('TS10TEST')).toBe('253');
    expect(bestRouteOf('TS10TEST', {})).toBe('253');
  });

  it('expires occupancy reports once the bus has moved away', () => {
    voteOccupancy('TS07TEST', 'busy', { pos: { lat: 17.385, lon: 78.4867 } });
    expect(occupancyOf('TS07TEST', loadCrowd(), { lat: 17.385, lon: 78.4867 })).toBe('busy');
    expect(occupancyOf('TS07TEST', loadCrowd(), { lat: 17.45, lon: 78.55 })).toBe('none');
  });
});
