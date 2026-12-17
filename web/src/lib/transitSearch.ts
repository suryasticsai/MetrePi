/* Smart transit search: turns a short natural-language query into an action.
 * Local rules keep it instant; the AI tab handles open-ended questions. */

export type TransitIntent =
  | { kind: 'route'; route: string }
  | { kind: 'place'; place: string }
  | { kind: 'plan'; from: string; to: string }
  | { kind: 'stop'; place: string }
  | { kind: 'none' };

const clean = (s: string) => s.replace(/[?.!,]+$/g, '').replace(/\s+/g, ' ').trim();

export function parseTransitQuery(input: string): TransitIntent {
  const q = clean(input || '');
  if (!q) return { kind: 'none' };
  const t = q.toLowerCase();

  const plan = q.match(/\bfrom\s+(.+?)\s+to\s+(.+)/i);
  if (plan) return { kind: 'plan', from: clean(plan[1]!), to: clean(plan[2]!) };

  // "where is 8A", "8A live", "track 216", "bus 127"
  const route = t.match(/\b(\d{1,3}[a-z]{0,3}(?:\/[a-z0-9]{1,6})?)\b/);
  if (route && /\b(bus|route|rt|where|track|live|no|number)\b/.test(t)) {
    return { kind: 'route', route: route[1]!.toUpperCase() };
  }
  if (/^\d{1,3}[a-z]{0,3}$/i.test(q)) return { kind: 'route', route: q.toUpperCase() };

  const planTo = q.match(/\b(?:want|need|have)\s+to\s+(?:go|reach|travel|get)\s+to\s+(.+)/i);
  if (planTo) return { kind: 'place', place: clean(planTo[1]!) };

  const stop = q.match(/\bstops?\b/i);
  if (stop) {
    const name = clean(q.replace(/\b(stops?|bus(es)?)\b/gi, ' ').replace(/\b(near|around|in|at)\b/gi, ' '));
    return { kind: 'stop', place: name || q };
  }

  const place = q.match(/\b(?:near|around|in|at)\s+(.+)/i);
  if (place) return { kind: 'place', place: clean(place[1]!) };

  return { kind: 'place', place: q };
}
