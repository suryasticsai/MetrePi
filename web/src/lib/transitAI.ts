/* ------------------------------------------------------------------
 * Transit-aware layer for the MetrePi AI assistant.
 * Parses plain-English bus/budget questions, plans journeys (including a
 * transfer point), tracks route numbers, lists departures and answers
 * with routes, live bus positions and a budget breakdown.
 * Credit: reclaim.city for the transit feed.
 * ------------------------------------------------------------------ */

import { tgPlan, tgBuses, tgStops, tgDepartures, resolvePlace, estimateBusFare, formatMins, minutesBetween, TGSRC_CENTER, findStop } from './tgSrc';
import type { TGPlan } from './tgSrc';
import { todaySummary } from './crowd';
import { getRoute } from './osrm';

export interface TransitMap {
  center: { lat: number; lng: number };
  markers: Array<{ lat: number; lng: number; label: string; kind: 'pickup' | 'drop' }>;
  /** Road geometry [lng, lat][] when OSRM answered. */
  route?: number[][];
}

export interface TransitAIResult {
  a: string;
  table: { cols: string[]; rows: any[][] } | null;
  /** Optional map to show under the answer. */
  map?: TransitMap;
  /** Small generated stat chips. */
  stats?: Array<{ label: string; value: string }>;
  /** Follow-up questions the UI can offer as chips. */
  suggestions?: string[];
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
  if (m) return { from: tidy(m[2]), to: tidy(m[1]).replace(/^(?:go|get|reach|head|travel)\s+to\s+/i, '') };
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
  m = q.match(/\bfrom\s+(.+)/i);
  if (m) return { from: tidy(m[1]) };
  return {};
}

/** A question is a transit question when it talks buses, routes or money. */
export function looksTransit(question: string): boolean {
  const t = question.toLowerCase();
  if (parseBudget(t) != null) return true;
  if (/\b(where|track|live|running)\b/.test(t) && /\b\d{1,3}[a-z]{0,2}\b/.test(t)) return true;
  return /\b(bus|buses|tgsrtc|transit|route|stop|departure|departures|journey|commute|travel|reach|mmts|metro|train)\b/.test(t);
}

function legLines(plan: TGPlan): string[] {
  const out: string[] = [];
  plan.legs.forEach((l) => {
    if (l.mode === 'bus') {
      out.push(`- Route ${l.route}: ${l.from}${l.depart ? ' at ' + l.depart : ''} → ${l.to}${l.arrive ? ' at ' + l.arrive : ''} (${formatMins(l.mins)})`);
    } else {
      out.push(`- Walk ${formatMins(l.mins)}${l.to ? ' to ' + l.to : ''}`);
    }
  });
  return out;
}

function planTable(plans: TGPlan[]): { cols: string[]; rows: any[][] } {
  const rows: any[][] = [];
  plans.forEach((p) => p.legs.forEach((l) => rows.push([
    l.mode === 'bus' ? 'Bus' : 'Walk',
    l.route || '—',
    l.from || '—',
    l.to || '—',
    l.mode === 'bus' ? `${l.depart || ''}${l.arrive ? ' → ' + l.arrive : ''}`.trim() || '—' : '—',
    formatMins(l.mins),
  ])));
  return { cols: ['Mode', 'Route', 'From', 'To', 'Time', 'Duration'], rows };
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

/** Pull a transfer point out of "from A via B to C". */
function parseVia(question: string): string {
  const m = question.match(/\bvia\s+(.+?)(?=\s+to\s+|\s+at\s+|$)/i);
  return m ? tidy(m[1]) : '';
}

/**
 * Answer a transit question. Returns null when the question is not about
 * buses/travel/budget, so the other AI layers can handle it.
 */
export async function askTransit(question: string): Promise<TransitAIResult | null> {
  if (!looksTransit(question)) return null;
  const text = question.toLowerCase();
  const budget = parseBudget(question);
  const via = parseVia(question);
  const qNoVia = via
    ? question.replace(new RegExp('via\\s+' + via.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'), ' ')
    : question;
  const { from: askedFrom, to } = parsePlaces(qNoVia);
  const wantsTrain = /\b(train|trains|mmts|metro)\b/.test(text);

  // Crowd-sourced occupancy: "how full is 8A", "any seats?".
  if (!to && /\b(crowd|crowded|occup|occupied|full|seats?|empty)\b/.test(text)) {
    const s = todaySummary();
    return {
      a: `Passenger reports right now: ${s.byOcc.seats} bus${s.byOcc.seats === 1 ? '' : 'es'} with seats, ${s.byOcc.busy} busy, ${s.byOcc.full} full (${s.occReports} occupancy reports, ${s.routeReports} route numbers suggested). Add yours by tapping a bus on the Transit map.`,
      table: {
        cols: ['Status', 'Buses'],
        rows: [['Seats available', s.byOcc.seats], ['Mostly occupied', s.byOcc.busy], ['Fully occupied', s.byOcc.full]],
      },
    };
  }

  // Route tracking: "where is 8A", "track 8A bus".
  const routeM = !budget ? question.match(/\b(\d{1,3}[a-z]{0,2}(?:\/[a-z0-9]+)?)\b/i) : null;
  if (!to && routeM && /\b(where|track|locate|live|position|running|status)\b/.test(text)) {
    const route = String(routeM[1] || '').toUpperCase();
    const list = await tgBuses({ route, lat: TGSRC_CENTER.lat, lon: TGSRC_CENTER.lng, radius_m: 60000, limit: 100 });
    if (!list.length) return { a: `No live bus is reporting GPS for route ${route} right now. The timetable may still have trips.`, table: null };
    const nearest = [...list].sort((a, b) => (a.distance ?? 1e9) - (b.distance ?? 1e9))[0];
    return {
      a: `Route ${route}: ${list.length} live bus${list.length === 1 ? '' : 'es'} tracked.\n` +
        `- Nearest: ${nearest?.reg || 'bus'}${nearest?.speed != null ? `, ${Math.round(nearest.speed)} km/h` : ''}${nearest?.fix != null ? `, GPS ${nearest.fix < 60 ? Math.round(nearest.fix) + 's' : Math.round(nearest.fix / 60) + ' min'} old` : ''}.\n` +
        `Open the TGSRTC map for exact positions: https://maps.reclaim.city/tgsrtc/`,
      table: { cols: ['Bus', 'Speed', 'GPS'], rows: list.slice(0, 10).map((b) => [b.reg, b.speed != null ? Math.round(b.speed) + ' km/h' : 'stopped', b.fix != null ? Math.round(b.fix) + 's' : 'live']) },
    };
  }

  // Departures from a stop: "next bus from Charminar", "buses at Koti".
  if (!to && askedFrom) {
    const deps = await tgDepartures(askedFrom, { window_min: 60, limit: 8 });
    if (!deps.length) return { a: `No departures listed from ${askedFrom} in the next hour. Try another stop or check the TGSRTC map.`, table: null };
    return {
      a: `Next buses from ${askedFrom}:\n` + deps.map((d) => `- ${d.route} towards ${d.to || 'destination'} in ${formatMins(d.mins)}${d.live ? ' (live bus)' : ''}`).join('\n'),
      table: { cols: ['Route', 'Towards', 'In'], rows: deps.map((d) => [d.route, d.to || '—', formatMins(d.mins)]) },
    };
  }

  if (!to) {
    if (wantsTrain) return { a: 'Train timings (MMTS / Hyderabad Metro) are not in the TGSRTC open data feed, so I can only plan buses right now. Say "from X to Y" and I\'ll plan the bus route.', table: null };
    return null;
  }

  let from = askedFrom ? await resolvePlace(askedFrom) : undefined;
  if (!from) from = await whereAmI() || undefined;
  if (!from) {
    return {
      a: `I can plan that. Where are you starting from? Say "From <place> to ${to}" — or allow location access and I'll use your nearest stop.`,
      table: null,
    };
  }

  const toPlace = await resolvePlace(to);
  const first = await tgPlan(from, via ? await resolvePlace(via) : toPlace);
  if (!first.legs.length) {
    return {
      a: `I couldn't find a TGSRTC bus route from ${first.from} to ${first.to} right now. Night hours have few buses; try again after 05:00 or check the TGSRTC map.${wantsTrain ? ' Train data is not available in this feed.' : ''}`,
      table: null,
    };
  }

  const plans: TGPlan[] = [first];
  let wait = 0;
  if (via) {
    const lastLeg = [...first.legs].reverse().find((l) => l.mode === 'bus');
    const second = await tgPlan(first.to, toPlace, lastLeg?.arrive ? { time: lastLeg.arrive } : undefined);
    if (second.legs.length) {
      wait = minutesBetween(lastLeg?.arrive, second.legs.find((l) => l.mode === 'bus')?.depart);
      plans.push(second);
    }
  }

  const totalMins = plans.reduce((s, p) => s + p.totalMins, 0) + wait;
  const totalBuses = plans.reduce((s, p) => s + p.buses, 0);
  const fare = plans.reduce((s, p) => s + estimateBusFare(p), 0);

  const lines: string[] = [];
  const lastPlan = plans[plans.length - 1];
  lines.push(plans.length > 1
    ? `Full trip ${first.from} → ${lastPlan?.to || toPlace} via ${first.to}: ${formatMins(totalMins)}, ${totalBuses} bus leg${totalBuses === 1 ? '' : 's'}${wait ? `, ${formatMins(wait)} transfer wait` : ''}.`
    : `Best bus from ${first.from} to ${first.to}: ${totalBuses} bus${totalBuses === 1 ? '' : 'es'}, about ${formatMins(totalMins)}.`);
  plans.forEach((p, i) => {
    const prev = plans[i - 1];
    if (i > 0 && prev) lines.push(`Transfer at ${prev.to}${wait ? ` (wait ${formatMins(wait)})` : ''}:`);
    lines.push(...legLines(p));
  });

  if (budget != null) {
    const left = budget - fare;
    lines.push(`Budget ₹${budget}: bus fare ≈ ₹${fare} (estimate).`);
    if (left < 0) lines.push(`That's about ₹${-left} over budget. Try a shorter stretch, or walk part of the way.`);
    else lines.push(`₹${left} left ≈ ${(left / AUTO_RATE).toFixed(1)} km auto at ₹${AUTO_RATE}/km for the last mile. Book one from the Ride tab if you need it.`);
  }

  if (wantsTrain) lines.push('Train (MMTS / Metro) timings are not in this feed, so this is the bus option.');

  const finalTo = lastPlan?.to || first.to;
  const askedTo = toPlace.toLowerCase().split(' ')[0] || '';
  const gotTo = finalTo.toLowerCase();
  if (!via && askedTo && !gotTo.includes(askedTo) && !askedTo.includes(gotTo.split(' ')[0] || '')) {
    lines.push(`(I matched "${toPlace}" to the closest stop in the feed: ${finalTo}.)`);
  }

  // Show the journey on a map under the answer.
  let map: TransitMap | undefined;
  try {
    const [a, b] = await Promise.all([findStop(first.from), findStop(toPlace)]);
    if (a && b && Number.isFinite(a.lat) && Number.isFinite(b.lat)) {
      const road = await getRoute({ lat: a.lat, lng: a.lon }, { lat: b.lat, lng: b.lon }).catch(() => null);
      map = {
        center: { lat: (a.lat + b.lat) / 2, lng: (a.lon + b.lon) / 2 },
        markers: [
          { lat: a.lat, lng: a.lon, label: 'From: ' + a.name, kind: 'pickup' },
          { lat: b.lat, lng: b.lon, label: 'To: ' + b.name, kind: 'drop' },
        ],
        route: road?.geometry,
      };
    }
  } catch { /* map is optional */ }

  const stats = [
    { label: 'Time', value: formatMins(totalMins) },
    { label: 'Buses', value: String(totalBuses) },
    { label: 'Fare est.', value: '₹' + fare },
    ...(budget != null ? [{ label: 'Budget left', value: '₹' + Math.max(0, budget - fare) }] : []),
    ...(wait ? [{ label: 'Transfer', value: formatMins(wait) }] : []),
  ];
  const firstRoute = plans.flatMap((p) => p.legs).find((l) => l.route)?.route;
  const suggestions = [
    `Return trip from ${lastPlan?.to || toPlace} to ${first.from}`,
    budget != null ? `What can I do with ₹${budget}?` : 'Bus + auto for the last mile?',
    firstRoute ? `Where is ${firstRoute} bus now?` : 'Show nearby buses',
  ];

  return { a: lines.join('\n'), table: planTable(plans), map, stats, suggestions };
}
