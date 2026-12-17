import { describe, expect, it } from 'vitest';
import { parseTransitQuery } from './transitSearch';

describe('parseTransitQuery', () => {
  it('reads a route number', () => {
    expect(parseTransitQuery('where is 8A bus')).toEqual({ kind: 'route', route: '8A' });
    expect(parseTransitQuery('track 216 live')).toEqual({ kind: 'route', route: '216' });
    expect(parseTransitQuery('8A')).toEqual({ kind: 'route', route: '8A' });
  });

  it('reads a from/to plan', () => {
    expect(parseTransitQuery('from Charminar to Uppal')).toEqual({ kind: 'plan', from: 'Charminar', to: 'Uppal' });
  });

  it('reads a destination wish', () => {
    expect(parseTransitQuery('I want to go to Gachibowli')).toEqual({ kind: 'place', place: 'Gachibowli' });
  });

  it('reads places and stops', () => {
    expect(parseTransitQuery('buses near Uppal')).toEqual({ kind: 'place', place: 'Uppal' });
    expect(parseTransitQuery('stops near Charminar')).toEqual({ kind: 'stop', place: 'Charminar' });
  });

  it('handles empty input', () => {
    expect(parseTransitQuery('   ')).toEqual({ kind: 'none' });
  });
});
