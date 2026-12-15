import { describe, expect, it } from 'vitest';
import { askLocally } from './ai';

const drivers = [
  { id: 'd1', name: 'Ravi Kumar', vehicleNo: 'TS09AB1234' },
  { id: 'd2', name: 'Sita Reddy', vehicleNo: 'TS09CD5678' },
];

const trips = [
  { driverId: 'd1', driverName: 'Ravi Kumar', mode: 'auto', startDate: '2026-12-01', endDate: '2026-12-01', status: 'completed' },
  { driverId: 'd1', driverName: 'Ravi Kumar', mode: 'auto', startDate: '2026-12-02', endDate: '2026-12-02', status: 'completed' },
  { driverId: 'd2', driverName: 'Sita Reddy', mode: 'auto', startDate: '2026-12-03', endDate: '2026-12-03', status: 'completed' },
];

describe('askLocally', () => {
  it('answers "Most trips" without the word who', () => {
    const res = askLocally('Most trips', trips, drivers);
    expect(res).not.toBeNull();
    expect(res!.a).toContain('Ravi Kumar');
    expect(res!.a).toContain('2');
    expect(res!.table!.cols).toEqual(['Driver', 'Trips', 'Days']);
  });

  it('answers "Who drove the most trips?"', () => {
    const res = askLocally('Who drove the most trips?', trips, drivers);
    expect(res).not.toBeNull();
    expect(res!.a).toContain('Ravi Kumar');
  });

  it('does not throw when a driver has no name', () => {
    const res = askLocally('Most trips', trips, [{ id: 'd3' }]);
    expect(res).not.toBeNull();
  });

  it('returns null for something it cannot answer', () => {
    expect(askLocally('what is the weather', trips, drivers)).toBeNull();
  });
});
