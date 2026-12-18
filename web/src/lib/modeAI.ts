/* Chooses Bus, Auto or Both from the trip, the hour, budget and your habits. */

export type TravelMode = 'bus' | 'auto' | 'both';

export interface ModeContext {
  hour: number;
  busLegs: number;
  totalMins: number;
  walkMins: number;
  hasRoute: boolean;
  budget?: number;
  /** Your usual time for this commute, from saved runs. */
  savedAvgMins?: number;
}

export interface ModeAdvice {
  mode: TravelMode;
  title: string;
  why: string[];
}

export function recommendMode(c: ModeContext): ModeAdvice {
  const night = c.hour >= 22 || c.hour < 6;
  const why: string[] = [];

  if (!c.hasRoute || c.busLegs === 0) {
    return { mode: 'auto', title: 'Auto is your best bet', why: ['No TGSRTC bus route is running for this trip right now.'] };
  }
  if (night) {
    return { mode: 'auto', title: 'Take an auto at this hour', why: ['It is late and buses are sparse after 22:00.', 'An auto is safer and faster door to door.'] };
  }

  if (c.budget != null && c.budget < 40) why.push(`A tight ₹${c.budget} budget: the bus is the cheapest option.`);
  if (c.walkMins >= 12) why.push(`${c.walkMins} min of walking to/from the stops.`);
  if (c.savedAvgMins && c.totalMins < c.savedAvgMins - 3) why.push(`${Math.round(c.savedAvgMins - c.totalMins)} min faster than your usual commute.`);
  if (c.totalMins >= 55) why.push(`${Math.round(c.totalMins)} min by bus is a long ride.`);

  if (c.walkMins >= 12 || c.totalMins >= 55) {
    why.push('An auto for the last mile removes the long walk.');
    return { mode: 'both', title: 'Bus + auto for the last mile', why };
  }
  if (c.totalMins <= 15) {
    why.push('Short trip: the bus is quick and cheap.');
    return { mode: 'bus', title: 'Bus is enough', why };
  }
  why.push('The bus covers the distance; keep auto as a backup.');
  return { mode: 'bus', title: 'Bus first', why };
}
