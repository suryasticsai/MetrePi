/* Walk-vs-wait: is it quicker to walk toward an approaching bus, or stand still? */

export interface WalkWaitResult {
  /** Minutes until the bus reaches you if you wait. */
  waitMins: number;
  /** Minutes until you meet the bus if you walk toward it. */
  meetMins: number;
  /** Minutes saved by walking. */
  savedMins: number;
  /** Metres you'd walk to meet it. */
  walkM: number;
  verdict: 'walk' | 'wait';
}

/**
 * busDistanceM: how far the bus is from you.
 * busSpeedKmh: its current speed (0 → cannot predict).
 * walkMpm: your walking pace in metres per minute (default 75 ≈ 4.5 km/h).
 */
export function walkVsWait(busDistanceM: number, busSpeedKmh: number, walkMpm = 75): WalkWaitResult | null {
  if (!(busDistanceM > 0) || !(busSpeedKmh > 2)) return null;
  const busMpm = (busSpeedKmh * 1000) / 60;
  const waitMins = busDistanceM / busMpm;
  const meetMins = busDistanceM / (busMpm + walkMpm);
  const savedMins = Math.max(0, waitMins - meetMins);
  return {
    waitMins: Math.round(waitMins * 10) / 10,
    meetMins: Math.round(meetMins * 10) / 10,
    savedMins: Math.round(savedMins * 10) / 10,
    walkM: Math.round(walkMpm * meetMins),
    verdict: savedMins >= 1 ? 'walk' : 'wait',
  };
}
