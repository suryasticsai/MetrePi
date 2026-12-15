/* ------------------------------------------------------------------
 * Transit-aware layer for the MetrePi AI assistant.
 * Parses plain-English bus/budget questions, plans the journey with the
 * TGSRTC data and answers with routes, live bus positions and a budget
 * breakdown. Credit: reclaim.city for the transit feed.
 * ------------------------------------------------------------------ */

import { tgPlan, tgBuses, tgStops, formatMins } from './tgSrc';
import type { TGPlan, TGLiveBus } from './tgSrc';

export interface TransitAIResult {
  a: string;
  table: { cols: string[]; rows: any[][] } | null;
}

/** ₹ per km assumed for the last-mile auto when comparing against a budget. */
const AUTO_RATE = 15;

export function parseBudget(question: string): number | null {
  const t = question.toLowerCase();
  const m = t.match(/(?:₹|rs\.?|rupees?)\s*(\d+)/) || t.match(/(\d+)\s*(?:rs|rupees|₹|\/-)/);
  return m ? Number(m[1]) : null;
}

/** Strip filler that follows a place name: "Secunderabad bus location" -> "Secunderabad". */
function tidy(s?: string): string {
  let out = String(s || '').trim().replace(/[?.!,]+$/g, '').trim();
  let prev = '';
  while (out !== prev) {
    prev = out;
    out = out
      .replace(/\s+(?:at|by|before|within|under|using|with|on|in)\s+.*$/i, '')
      .replace(/\s+(?:bus(?:es)?|location|live|now|please|today|tomorrow|route|stop|timing|timings|departure|departures)$/i, '')
      .trim();
  }
  return out;
}

export function parsePlaces(question: string): { from?: string; to?: string } {
  const q = question.trim();
  let m = q.match(/\bfrom\s+(.+?)\s+to\s+(.+)/i);
  if (m) return { from: tidy(m[1]), to: tidy(m[2]) };
  m = q.match(/\bto\s+(.+?)\s+from\s+(.+)/i);
  if (m) return { from: tidy(m[2]), to: tidy(m[1]) };
  m = q.match(/^(.+?)\s+to\s+(.+)$/i);
  if (m) {
    const maybeFrom = tidy(m[1]);
    if (maybeFrom && !/\d/.test(maybeFrom) && !/\b(i|need|want|have|going|go|get|reach|travel|head|ride|budget|rs)\b/i.test(maybeFrom)) {
      return { from: maybeFrom, to: tidy(m[2]) };
    }
  }
  m = q.match(/\b(?:go|going|travel|commute|get|reach|head|ride)\s+to\s+(.+)/i);
  if (m) return { to: tidy(m[1]) };
  m = q.match(/\bto\s+(.+)/i);
  if (m) return { to: tidy(m[1]) };
  return {};
}

/** A question is a transit question when it talks buses, routes or money. */
export function looksTransit(question: string): boolean {
  const t = question.toLowerCase();
  if (parseBudget(t) != null) return true;
  return /\b(bus|buses|tgsrtc|transit|route|stop|departure|departures|journey|commute|travel|reach)\b/.test(t);
}

/** Rough TGSRTC ordinary-city fare from ride time (≈21 km/h average). */
function estimateFare(plan: TGPlan): number {
  const rideMins = plan.legs.filter((l) => l.mode === 'bus').reduce((s, l) => s + l.mins, 0);
  const km = Math.max(1, rideMins * 0.35);
  return Math.max(10, Math.round(10 + 1.1 * Math.max(0, km - 2)));
}

async function whereAmI(): Promise<string | null> {
  if (typeof navigator === 'undefined' || !navigator.geolocation) return null;
  const pos = await new Promise<GeolocationPosition | null>((resolve) => {
    try {
      navigator.geolocation.getCurrentPosition((p) => resolve(p), () => resolve(null), { timeout: 8000, maximumAge: 60000 });
    } catch { resolve(null); }
  });
  if (!pos) return null;
  const lat = pos.coords.latitude;
  const lon = pos.coords.longitude;
  try {
    const stops = await tgStops(undefined, lat, lon, 1);
    if (stops[0]) return stops[0].name;
  } catch { /* fall through */ }
  return `${lat.toFixed(3)},${lon.toFixed(3)}`;
}

/**
 * Answer a transit question. Returns null when the question is not about
 * buses/travel/budget, so the other AI layers can handle it.
 */
export async function askTransit(question: string): Promise<TransitAIResult | null> {
  if (!looksTransit(question)) return null;
  const budget = parseBudget(question);
  const { from: askedFrom, to } = parsePlaces(question);
  if (!to) return null;

  let from = askedFrom;
  if (!from) from = await whereAmI() || undefined;
  if (!from) {
    return {
      a: `I can plan that. Where are you starting from? Say "From <place> to ${to}" — or allow location access and I'll use your nearest stop.`,
      table: null,
    };
  }

  const plan = await tgPlan(from, to);
  if (!plan.legs.length) {
    return {
      a: `I couldn't find a TGSRTC bus route from ${from} to ${to}. Try a nearby landmark, or open the TGSRTC map.`,
      table: null,
    };
  }

  let live: TGLiveBus[] = [];
  try {
    const stops = await tgStops(from, undefined, undefined, 1);
    if (stops[0]) {
      live = await tgBuses({ lat: stops[0].lat, lon: stops[0].lon, radius_m: 1500, limit: 10 });
    }
  } catch { /* live buses are optional */ }

  const lines: string[] = [];
  lines.push(`Best bus from ${plan.from} to ${plan.to}: ${plan.buses} bus${plan.buses === 1 ? '' : 'es'}, about ${formatMins(plan.totalMins)}.`);
  plan.legs.forEach((l) => {
    if (l.mode === 'bus') {
      lines.push(`- Route ${l.route}: ${l.from}${l.depart ? ' at ' + l.depart : ''} → ${l.to}${l.arrive ? ' at ' + l.arrive : ''} (${formatMins(l.mins)})`);
    } else {
      lines.push(`- Walk ${formatMins(l.mins)}${l.to ? ' to ' + l.to : ''}`);
    }
  });

  if (live.length) {
    const nearest = live[0];
    if (nearest) {
      const age = nearest.fix != null ? `${nearest.fix < 60 ? nearest.fix + 's' : Math.round(nearest.fix / 60) + ' min'} old GPS` : 'GPS active';
      lines.push(`Live buses near ${from}: ${live.length} tracked · nearest ${nearest.reg}${nearest.route ? ' on route ' + nearest.route : ''} (${age}).`);
    }
  } else {
    lines.push(`No live GPS buses near ${from} right now; the timetable still runs.`);
  }

  if (budget != null) {
    const fare = estimateFare(plan);
    const left = budget - fare;
    lines.push(`Budget ₹${budget}: bus fare ≈ ₹${fare} (estimate).`);
    if (left < 0) {
      lines.push(`That's about ₹${-left} over budget. Try a shorter stretch, or walk part of the way.`);
    } else {
      lines.push(`₹${left} left ≈ ${(left / AUTO_RATE).toFixed(1)} km auto at ₹${AUTO_RATE}/km for the last mile. Book one from the Ride tab if you need it.`);
    }
  }

  const rows: any[][] = plan.legs.map((l) => [
    l.mode === 'bus' ? 'Bus' : 'Walk',
    l.route || '—',
    l.from || '—',
    l.to || '—',
    l.mode === 'bus' ? `${l.depart || ''}${l.arrive ? ' → ' + l.arrive : ''}`.trim() || '—' : '—',
    formatMins(l.mins),
  ]);

  return { a: lines.join('\n'), table: { cols: ['Mode', 'Route', 'From', 'To', 'Time', 'Duration'], rows } };
}
