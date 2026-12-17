import { describe, expect, it } from 'vitest';
import { busPinHtml, distLabel, distanceM, gpsAge } from './busMap';

const bus = { reg: 'TS07Z4106', lat: 17.385, lon: 78.486, bearing: 90, route: '8A', speed: 14, fix: 30 };

describe('busMap', () => {
  it('shows the route number and never the registration on the pin', () => {
    const html = busPinHtml(bus);
    expect(html).toContain('8A');
    expect(html).not.toContain('TS07Z4106');
    expect(html).toContain('rotate(90deg)');
  });

  it('falls back to the pi mark when the route is unknown', () => {
    expect(busPinHtml({ ...bus, route: '' })).toContain('π');
    expect(busPinHtml(bus)).not.toContain('π');
  });

  it('colours the bus by occupancy', () => {
    expect(busPinHtml({ ...bus, occupancy: 'full' })).toContain('#cf222e');
    expect(busPinHtml({ ...bus, occupancy: 'seats' })).toContain('#16a34a');
    expect(busPinHtml({ ...bus, occupancy: 'busy' })).toContain('#f97316');
    expect(busPinHtml(bus)).toContain('#12b3c7');
  });

  it('marks moving buses for the motion trails', () => {
    expect(busPinHtml(bus)).toContain('moving');
    expect(busPinHtml({ ...bus, speed: 0 })).not.toContain('moving');
  });

  it('draws parked buses dimmed with the pi fallback', () => {
    const html = busPinHtml({ ...bus, route: '' }, true);
    expect(html).toContain('π');
    expect(html).toContain('sleeping');
  });

  it('formats distances and GPS ages', () => {
    expect(distLabel(420)).toBe('420 m');
    expect(distLabel(2400)).toBe('2.4 km');
    expect(gpsAge(30)).toBe('30 sec old');
    expect(gpsAge(180)).toBe('3 min old');
  });

  it('measures great-circle distance', () => {
    const d = distanceM({ lat: 17.385, lon: 78.4867 }, { lat: 17.3949, lon: 78.4867 });
    expect(d).toBeGreaterThan(1000);
    expect(d).toBeLessThan(1200);
  });
});
