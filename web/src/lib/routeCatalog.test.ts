import { describe, expect, it } from 'vitest';
import { addRoutes, sortRoutes, suggestRoutes } from './routeCatalog';

describe('route catalog', () => {
  it('sorts routes naturally', () => {
    expect(sortRoutes(['216', '8A', '10', '8', '8B'])).toEqual(['8', '8A', '8B', '10', '216']);
  });

  it('suggests by prefix and remembers routes', () => {
    addRoutes(['8A', '8B', '80', '216', '10H']);
    const s = suggestRoutes('8');
    expect(s).toContain('8A');
    expect(s).toContain('8B');
    expect(s).toContain('80');
    expect(s).not.toContain('216');
  });

  it('returns nothing for an empty prefix', () => {
    expect(suggestRoutes('')).toEqual([]);
  });
});
