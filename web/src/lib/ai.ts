/* ------------------------------------------------------------------
 * MetrePi AI Assistant — Symplyve-style wrapper
 * Two layers: local-first answers, then AI CDN wrapper fallback.
 * Credit pattern: Symplyve (suryasticsai/Symplyve)
 * ------------------------------------------------------------------ */
// @ts-nocheck

const ASK_MONTHS: Record<string, number> = {
  january: 1, jan: 1, february: 2, feb: 2, march: 3, mar: 3, april: 4, apr: 4,
  may: 5, june: 6, jun: 6, july: 7, jul: 7, august: 8, aug: 8,
  september: 9, sept: 9, sep: 9, october: 10, oct: 10, november: 11, nov: 11,
  december: 12, dec: 12
};

const todayISO = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const fmtISO = (iso: string) => {
  const y = iso.slice(0, 4);
  const m = Number(iso.slice(5, 7));
  const d = Number(iso.slice(8, 10));
  return `${d} ${['January','February','March','April','May','June','July','August','September','October','November','December'][m - 1]} ${y}`;
};

const addDays = (iso: string, n: number) => {
  const t = new Date(`${iso}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() + n);
  return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, '0')}-${String(t.getUTCDate()).padStart(2, '0')}`;
};

const askRange = (text: string) => {
  const today = todayISO();
  const thisYear = Number(today.slice(0, 4));
  let iso: string | null = null;
  let assumed = false;

  let mIso = text.match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
  if (mIso) iso = `${mIso[1]}-${mIso[2].padStart(2, '0')}-${mIso[3].padStart(2, '0')}`;
  else if ((mIso = text.match(/\b(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})\b/))) iso = `${mIso[3]}-${mIso[2].padStart(2, '0')}-${mIso[1].padStart(2, '0')}`;

  if (iso) return { start: iso, end: iso, label: fmtISO(iso), assumedYear: assumed ? iso.slice(0, 4) : '' };

  if (/\btoday\b/.test(text)) return { start: today, end: today, label: `today (${fmtISO(today)})` };
  if (/\btomorrow\b/.test(text)) { const d = addDays(today, 1); return { start: d, end: d, label: `tomorrow (${fmtISO(d)})` }; }
  if (/\byesterday\b/.test(text)) { const d = addDays(today, -1); return { start: d, end: d, label: `yesterday (${fmtISO(d)})` }; }

  const cur = Number(today.slice(5, 7));
  const rel = /\bthis month\b/.test(text) ? 0 : /\bnext month\b/.test(text) ? 1 : /\blast month\b/.test(text) ? -1 : null;
  if (rel !== null) {
    const t = new Date(thisYear, cur - 1 + rel, 1);
    const r = askMonthRange(t.getFullYear(), t.getMonth() + 1);
    return { ...r, label: MONTH_NAMES[t.getMonth()] + ' ' + t.getFullYear() };
  }

  if ((mIso = text.match(/\b(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept|sep|oct|nov|dec)\b\.?(?:\s+(\d{4}))?/i))) {
    const y = mIso[2] ? +mIso[2] : (assumed = true, thisYear);
    const r = askMonthRange(y, ASK_MONTHS[mIso[1].toLowerCase()]);
    return { ...r, label: MONTH_NAMES[ASK_MONTHS[mIso[1].toLowerCase()] - 1] + ' ' + y, assumedYear: assumed ? String(y) : '' };
  }

  if (/\bthis year\b/.test(text)) return { start: `${thisYear}-01-01`, end: `${thisYear}-12-31`, label: String(thisYear) };
  if (/\blast year\b/.test(text)) return { start: `${thisYear - 1}-01-01`, end: `${thisYear - 1}-12-31`, label: String(thisYear - 1) };
  if ((mIso = /\b(20\d{2})\b/.exec(text))) return { start: `${mIso[1]}-01-01`, end: `${mIso[1]}-12-31`, label: mIso[1] };
  return null;
};

const askMonthRange = (y: number, m: number) => {
  const last = new Date(y, m, 0).getDate();
  return { start: `${y}-${String(m).padStart(2, '0')}-01`, end: `${y}-${String(m).padStart(2, '0')}-${String(last).padStart(2, '0')}` };
};

const overlapDays = (l: any, r: any | null) => {
  if (!r) return 1;
  const s = l.startDate > r.start ? l.startDate : r.start;
  const e = l.endDate < r.end ? l.endDate : r.end;
  return e < s ? 0 : Math.round((new Date(e).getTime() - new Date(s).getTime()) / 86400000) + 1;
};

export const askLocally = (question: string, trips: any[], drivers: any[]) => {
  const text = question.toLowerCase().replace(/[?!]+$/g, '').trim();
  const wants = (re: RegExp) => re.test(text);

  const range = askRange(text);
  const when = range ? (range.start === range.end ? ' on ' + range.label : ' in ' + range.label) : '';
  const assumed = range && range.assumedYear ? ` (I assumed ${range.assumedYear} because no year was given.)` : '';

  let statuses: string[] = ['approved', 'completed'];
  let explicit = false;
  if (wants(/\bincluding pending\b|\bpending and approved\b|\bapproved and pending\b|\bwith pending\b|\ball requests\b|\bevery request\b/)) { statuses = ['pending', 'approved', 'completed']; explicit = true; }
  else if (wants(/\bpending\b|\bawaiting\b|\bwaiting for approval\b/)) { statuses = ['pending']; explicit = true; }
  else if (wants(/\brejected\b|\bdeclined\b|\bcancelled\b/)) { statuses = ['rejected', 'cancelled']; explicit = true; }

  let typeKey = '';
  if (wants(/\bwfh\b|work from home|\bremote\b/)) typeKey = 'wfh';
  else if (wants(/\bcasual\b/)) typeKey = 'casual';

  const pool = trips.filter((t: any) => statuses.includes((t.status || '').toLowerCase()) && (!typeKey || (t.mode || '').toLowerCase() === typeKey) && (!range || overlapDays(t, range) > 0));

  const full = drivers.filter((e: any) => {
    const n = String(e.name || '').toLowerCase();
    return n && text.includes(n);
  });
  let people = full;
  if (!people.length) {
    people = drivers.filter((e: any) => {
      const first = String(e.name || '').split(' ')[0].toLowerCase();
      return first.length > 2 && new RegExp('\\b' + first.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b').test(text);
    });
  }
  if (people.length > 1 && !full.length) {
    return { a: `More than one person matches: ${people.map(p => p.name).join(', ')}. Please use the full name.`, table: null };
  }
  const person = people.length === 1 ? people[0] : (full.length === 1 ? full[0] : null);

  const asc = wants(/\b(least|fewest|lowest|minimum|less)\b/);
  if (!person && wants(/\b(most|more|highest|maximum|max|top|longest|least|fewest|lowest|minimum|less)\b/) && wants(/\b(trips?|rides?|off|absent|holiday|time off|wfh)\b/)) {
    const totals = drivers.map((e: any) => {
      const mine = pool.filter((t: any) => t.driverId === e.id || t.driverName === e.name);
      return { name: e.name || e.id || 'Unknown driver', trips: mine.length, days: mine.reduce((s: number, t: any) => s + overlapDays(t, range), 0) };
    });
    const sorted = [...totals].sort((a: any, b: any) => asc ? a.days - b.days : b.days - a.days);
    if (!sorted.length) return { a: 'There are no drivers in the system yet.', table: null };
    const best = sorted[0].days;
    const leaders = sorted.filter((t: any) => t.days === best);
    let a: string;
    if (!asc && best === 0) {
      a = `Nobody has taken any trip${when} (${statuses.join(', ')}).`;
    } else {
      const names = leaders.length > 5 ? leaders.slice(0, 5).map((t: any) => t.name).join(', ') + ` and ${leaders.length - 5} more` : leaders.map((t: any) => t.name).join(' and ');
      a = asc
        ? (best === 0 ? `${leaders.length} person${leaders.length === 1 ? ' has' : 's have'} taken no trip${when} (${statuses.join(', ')}): ${names}.`
          : `${names} took the least trip${when}: ${best} trip(s) (${statuses.join(', ')}).`)
        : `${names} ${leaders.length > 1 ? 'are tied for the most' : 'took the most'} trip${when}: ${best} trip(s) (${statuses.join(', ')}).`;
    }
    return {
      a: a + assumed,
      table: { cols: ['Driver', 'Trips', 'Days'], rows: sorted.slice(0, 10).map((t: any) => [t.name, t.trips, t.days]) }
    };
  }

  if (person && wants(/\bhow many|total|count|days|taken|take|took|used|balance|left|remaining|leave|leaves|history|summary|holiday|off/)) {
    const mine = pool.filter((t: any) => t.driverId === person.id || t.driverName === person.name).sort((a: any, b: any) => (a.startDate < b.startDate ? -1 : 1));
    const days = mine.reduce((s: number, t: any) => s + overlapDays(t, range), 0);
    if (!mine.length) return { a: `${person.name} has no ${statuses[0]}${typeKey} trip${when}.${assumed}`, table: null };
    const byType: Record<string, number> = {};
    mine.forEach((t: any) => { byType[t.mode || 'trip'] = (byType[t.mode || 'trip'] || 0) + overlapDays(t, range); });
    let a = `${person.name} has ${days} ${statuses[0]}${typeKey} trip day(s)${when} across ${mine.length} request(s): ` +
      Object.keys(byType).map(k => `${k} ${byType[k]}`).join(', ') + '.';
    return {
      a: a + assumed,
      table: { cols: ['Type', 'Dates', 'Days', 'Status'], rows: mine.slice(0, 50).map((t: any) => [t.mode || 'trip', `${t.startDate} to ${t.endDate}`, overlapDays(t, range), t.status]) }
    };
  }

  if (!person && (range || explicit || typeKey) && wants(/\bwho\b|\bwhich\b|anyone|anybody|everyone|\blist\b|\bshow\b|how many|\bcount\b|\bout\b|\boff\b|on leave|absent|do we have|are there|is there/)) {
    const items = [...pool].sort((a: any, b: any) => (a.startDate < b.startDate ? -1 : 1));
    const names = [...new Set(items.map((t: any) => t.driverName || t.driverId))];
    if (!items.length) return { a: `Nobody has ${statuses[0]}${typeKey} trip${when || ' recorded'}.${assumed}`, table: null };

    let a;
    if (range && range.start === range.end) {
      a = `${names.length} person${names.length === 1 ? ' has' : 'people have'} ${statuses[0]}${typeKey} trip${when}: ` +
        names.map((n: string) => { const t = items.find((x: any) => (x.driverName || x.driverId) === n); return `${n} (${t?.mode || 'trip'})`; }).join(', ') + '.';
    } else {
      a = `${names.length} person${names.length === 1 ? ' has' : 'people have'} ${statuses[0]}${typeKey} trip${when}: ${names.join(', ')}.`;
    }
    if (items.length > 50) a += ' Showing the first 50 records.';
    return {
      a: a + assumed,
      table: { cols: ['Driver', 'Type', 'Dates', 'Days', 'Status'], rows: items.slice(0, 50).map((t: any) => [t.driverName || t.driverId, t.mode || 'trip', `${t.startDate} to ${t.endDate}`, overlapDays(t, range), t.status]) }
    };
  }

  return null;
};

export const askTokens = (s: string) => (String(s).toLowerCase().match(/[a-z0-9]+/g) || []).filter(t => t.length > 1 && !ASK_STOP.has(t));

const ASK_STOP = new Set((
  'the a an of to in on at for and or is are was were be been do does did ' +
  'have has had we our you your i me my it its this that these those ' +
  'who whom what which when where why how many much any all with from by ' +
  'as about than then so if not no can could should would will shall tell ' +
  'show give list please there their they them he she his her ride rides ' +
  'trip trips passenger driver passenger drivers day days ' +
  'pending approved rejected completed cancelled expired request requests ' +
  'agreement agreed fare fare/km km kilometer kilometer distance status ' +
  'vehicle vehicle licence licence upi phone name name date date time ' +
  'today tomorrow yesterday week month year balance approval approvals ' +
  'policy holiday holidays driver passenger'
).split(' '));

const askChunks = (trips: any[], drivers: any[]) => {
  const chunks = drivers.map((d: any) => {
    const mine = trips.filter((t: any) => t.driverId === d.id || t.driverName === d.name).filter((t: any) => t.status !== 'rejected');
    mine.sort((a: any, b: any) => (a.startDate < b.startDate ? -1 : 1));
    const head = `Driver ${d.name} (${d.id}), ${d.vehicleNo || 'no vehicle'}, ${d.vehicleType || 'no type'}. ` +
      `Preferred rate ₹${d.preferredRate || 0}/km, status ${d.status || 'unknown'}.`;
    const lines = mine.map((t: any) => `- ${t.mode || 'trip'} ${t.startDate} to ${t.endDate} (${overlapDays(t, null)} day${overlapDays(t, null) === 1 ? '' : 's'}, ${t.status})`);
    return { emp: d, rows: mine, text: [head, ...(lines.length ? lines : ['- no trips recorded'])].join('\n') };
  });

  const byType: Record<string, number> = {};
  trips.filter((t: any) => t.status === 'approved').forEach((t: any) => { byType[t.mode || 'trip'] = (byType[t.mode || 'trip'] || 0) + 1; });
  const pending = trips.filter((t: any) => t.status === 'pending');
  chunks.push({
    emp: null, rows: [],
    text: [
      `Team summary as of ${todayISO()}: ${drivers.length} drivers.`,
      `Pending requests: ${pending.length ? pending.map((t: any) => `${t.driverName || t.driverId} ${t.startDate} to ${t.endDate}`).join('; ') : 'none'}.`,
      `Trips by type: ${Object.keys(byType).length ? Object.keys(byType).map(k => `${k} ${byType[k]}`).join(', ') : 'none'}.`
    ].join('\n')
  });
  return chunks;
};

export const askRetrieve = (question: string, trips: any[], drivers: any[], k = 6) => {
  const chunks = askChunks(trips, drivers).filter((c: any) => c.emp);
  const q = askTokens(question);
  const range = askRange(question.toLowerCase());
  const docs = chunks.map((c: any) => askTokens(c.text));
  const df: Record<string, number> = {};
  docs.forEach((d: string[]) => new Set(d).forEach((t: string) => { df[t] = (df[t] || 0) + 1; }));
  const N = chunks.length || 1;

  const scored = chunks.map((c: any, i: number) => {
    let score = 0;
    const tf: Record<string, number> = {};
    docs[i].forEach((t: string) => { tf[t] = (tf[t] || 0) + 1; });
    q.forEach((t: string) => { if (tf[t]) score += (1 + Math.log(tf[t])) * Math.log(1 + N / (1 + (df[t] || 0))); });
    const nameTokens = askTokens(c.emp.name);
    q.forEach((t: string) => { if (nameTokens.includes(t) || nameTokens.some((n: string) => n.startsWith(t) && t.length >= 3)) score += 6; });
    if (range) score += 3 * c.rows.filter((l: any) => overlapDays(l, range) > 0).length;
    return { c, score };
  });
  return scored.filter((x: any) => x.score > 0).sort((a: any, b: any) => b.score - a.score).slice(0, k).map((x: any) => x.c);
};

export const askPrompt = (question: string, retrieved: any[], trips: any[], drivers: any[]) => {
  const roster = drivers.slice(0, 200).map((d: any) => `${d.name} (${d.id}${d.vehicleNo ? ', ' + d.vehicleNo : ''})`).join('; ');
  const named = retrieved.length > 0;
  let table = '';
  if (!named && trips.length <= 200) {
    table = '\n\nAll trip records (Driver,Type,Start,End,Days,Status):\n' + trips
      .filter((t: any) => t.status !== 'rejected')
      .sort((a: any, b: any) => (a.startDate < b.startDate ? -1 : 1))
      .map((t: any) => [t.driverName || t.driverId, t.mode || 'trip', t.startDate, t.endDate, overlapDays(t, null), t.status].join(',')).join('\n');
  }
  const team = askChunks(trips, drivers).pop()!.text;
  const context = `Today is ${todayISO()}.\n\nDRIVER ROSTER (${drivers.length} people): ${roster}\n\n${team}` +
    (named ? '\n\nMOST RELEVANT RECORDS:\n' + retrieved.map((c: any) => c.text).join('\n\n') : '') + table;

  return 'You are the assistant for MetrePi, a per-km fare negotiation app for auto-rickshaw commuters. ' +
    'Answer the question using ONLY the context below. ' +
    'If the answer is not in the context, say you cannot tell from the data. ' +
    'Count carefully, quote exact dates and names, and keep the answer short.\n\n' +
    'CONTEXT:\n' + context + '\n\nQUESTION: ' + question;
};

export const askCleanText = (t: unknown) => {
  return String(t == null ? '' : t)
    .replace(/^﻿/, '')
    .replace(/�/g, '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim();
};

export const askCallAI = async (prompt: string, aiUrl?: string): Promise<string> => {
  const url = aiUrl || import.meta.env.VITE_AI_URL || 'https://ragina-crawler-ragina.vercel.app/api/ask';
  let lastError: any;
  for (let attempt = 1; attempt <= 2; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 40000);
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt }),
        signal: ctrl.signal
      });
      const raw = await res.text();
      if (!res.ok) {
        let msg = raw.slice(0, 200);
        try { const j = JSON.parse(raw); msg = j.error || j.message || msg; } catch (e) { /* not JSON */ }
        throw new Error(msg || `HTTP ${res.status}`);
      }
      if (/^\s*</.test(raw)) throw new Error('the AI service returned a web page instead of an answer');
      let data: any = raw;
      try { data = JSON.parse(raw.replace(/^﻿/, '')); } catch (e) { /* plain text */ }
      if (data && typeof data === 'object' && data.error && !data.text) throw new Error(data.error);
      const text = typeof data === 'string' ? data : (data.text ?? data.answer ?? data.response ?? data.result ?? data.message ?? '');
      const str = String(text);
      const junk = (str.match(/[�\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g) || []).length;
      const clean = askCleanText(str);
      if (clean.length < 2 || junk / (str.length || 1) > 0.3) throw new Error('the AI returned an unreadable reply');
      return clean;
    } catch (e: any) {
      lastError = e.name === 'AbortError' ? new Error('the AI took too long to answer') :
        (e instanceof TypeError ? new Error('could not reach the AI service (network or CORS)') : e);
      if (attempt < 2) await new Promise(r => setTimeout(r, 800));
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastError;
};

export const askAI = async (question: string, trips: any[], drivers: any[], aiUrl?: string): Promise<{ a: string; table: any | null }> => {
  const retrieved = askRetrieve(question, trips, drivers);
  const prompt = askPrompt(question, retrieved, trips, drivers);
  try {
    const text = await askCallAI(prompt, aiUrl);
    return { a: text, table: null };
  } catch (e: any) {
    const rows = [];
    retrieved.forEach((c: any) => c.rows.forEach((l: any) => rows.push([c.emp.name, l.mode || 'trip', `${l.startDate} to ${l.endDate}`, overlapDays(l, askRange(question.toLowerCase())), l.status])));
    if (!rows.length && retrieved.length) {
      return {
        a: `The AI service did not answer (${e.message}). From the table:\n\n` + retrieved.slice(0, 3).map((c: any) => c.text).join('\n\n'),
        table: null
      };
    }
    if (!rows.length) throw new Error(`The AI service did not answer (${e.message}). Try again in a moment.`);
    return {
      a: `The AI service did not answer (${e.message}). Here are the closest records from the table instead.`,
      table: { cols: ['Driver', 'Type', 'Dates', 'Days', 'Status'], rows: rows.slice(0, 30) }
    };
  }
};
