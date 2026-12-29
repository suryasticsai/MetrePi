import { describe, expect, it } from 'vitest';
import { trainPosition } from './railRadar';

describe('trainPosition', () => {
  it('interpolates along route geometry using segmentProgress', () => {
    const p = trainPosition({
      trainNumber: '12919', trainName: 'Test',
      geometry: { coordinates: [[17.0, 78.0], [18.0, 79.0]] },
      currentLocation: { segmentProgress: 0.5, bearingDegrees: 90, speedKmh: 60 },
    });
    expect(p).not.toBeNull();
    expect(p!.lat).toBeCloseTo(17.5, 2);
    expect(p!.lng).toBeCloseTo(78.5, 2);
  });

  it('returns null without geometry', () => {
    expect(trainPosition({ trainNumber: '12919', trainName: 'Test' })).toBeNull();
  });
});
