import { describe, expect, it } from 'vitest';
import { activeAutopilot, leaveBy, loadAutopilot, setAutopilot } from './autopilot';

describe('commute autopilot', () => {
  it('stores and removes a preference', () => {
    setAutopilot('c1', { on: true, arriveBy: '09:30' });
    expect(loadAutopilot().c1).toEqual({ on: true, arriveBy: '09:30' });
    expect(activeAutopilot()?.[0]).toBe('c1');
    setAutopilot('c1', { on: false, arriveBy: '09:30' });
    expect(loadAutopilot().c1).toBeUndefined();
  });

  it('works out when to leave', () => {
    expect(leaveBy('09:30', 34)).toBe('08:56');
    expect(leaveBy('00:10', 20)).toBe('23:50');
    expect(leaveBy('bad', 20)).toBe('');
  });
});
