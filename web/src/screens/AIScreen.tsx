import { useEffect, useRef, useState } from 'react';
import { BrainIcon, SparkIcon, CopyIcon } from '../components/Icons';
import { BusyButton, ClearInput } from '../components/ui';
import { toast } from '../lib/toast';
import { askAI, askLocally } from '../lib/ai';
import { askTransit } from '../lib/transitAI';
import { api } from '../lib/api';
import { MapView } from '../components/MapView';
import type { TransitMap } from '../lib/transitAI';
import type { Tab } from '../components/BottomNav';

interface Props { onNavigate?: (t: Tab) => void }

interface Entry {
  id: number;
  q: string;
  a: string;
  table: { cols: string[]; rows: any[][] } | null;
  source: 'local' | 'transit' | 'ai' | 'fallback';
  pending: boolean;
  error?: boolean;
  map?: TransitMap | null;
  stats?: Array<{ label: string; value: string }>;
  suggestions?: string[];
}

export function AIScreen(_props: Props) {
  const [question, setQuestion] = useState('');
  const [history, setHistory] = useState<Entry[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const [trips, setTrips] = useState<any[]>([]);
  const [drivers, setDrivers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const [t, d] = await Promise.all([
          api.listRides().catch(() => []),
          api.listDrivers().catch(() => []),
        ]);
        if (alive) { setTrips(t as any[]); setDrivers(d as any[]); }
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => { alive = false; };
  }, []);

  const ask = async (q: string) => {
    if (!q.trim() || busy) return;
    setBusy(true); setErr('');
    const entry: Entry = { id: Date.now() + Math.random(), q: q.trim(), a: '', table: null, source: 'local', pending: true };
    setHistory((h) => [entry, ...h].slice(0, 30));
    const patch = (p: Partial<Entry>) => setHistory((h) => h.map((e) => (e.id === entry.id ? { ...e, ...p } : e)));
    try {
      // Small talk / random chat: steer it back to something useful.
      const small = q.trim().toLowerCase().replace(/[!.?]+$/, '');
      if (/^(hi|hello|hey|yo|sup|what'?s up|how are you|thanks|thank you|ok|okay|hmm+|test|asdf+|lol|good (morning|evening|afternoon))$/.test(small)) {
        patch({
          a: "Hi! I'm your MetrePi travel assistant. Where do you want to go? Tell me a place or a bus route (like 8A) and I'll plan it and show it on the map.",
          source: 'local', pending: false,
        });
        return;
      }
      const transit = await askTransit(q);
      if (transit) {
        patch({ a: transit.a, table: transit.table, map: transit.map, stats: transit.stats, suggestions: transit.suggestions, source: 'transit', pending: false });
      } else {
        const local = askLocally(q, trips, drivers);
        if (local) {
          patch({ a: local.a, table: local.table, source: 'local', pending: false });
        } else {
          const res = await askAI(q, trips, drivers);
          patch({ a: res.a, table: res.table, source: res.table ? 'fallback' : 'ai', pending: false });
        }
      }
      setQuestion('');
    } catch (e: any) {
      const msg = e?.message || 'Something went wrong. Try rephrasing the question.';
      patch({ a: msg, error: true, pending: false });
      toast.error('AI could not answer', msg);
    } finally { setBusy(false); }
  };

  const hasData = trips.length > 0 || drivers.length > 0;

  // A question handed over from the Home mini-AI runs once the screen is ready.
  const draftAsked = useRef(false);
  useEffect(() => {
    if (loading || draftAsked.current) return;
    draftAsked.current = true;
    let d = '';
    try { d = sessionStorage.getItem('mp.aiDraft') || ''; sessionStorage.removeItem('mp.aiDraft'); } catch { /* ignore */ }
    if (d) { setQuestion(d); void ask(d); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading]);

  return (
    <div className="screen">
      <div className="card">
        <div className="trip-head">
          <h2><BrainIcon size={18} /> AI Assistant</h2>
          {history.length > 0 ? (
            <button type="button" className="btn ghost small" onClick={() => { setHistory([]); setErr(''); toast.info('Chat cleared'); }}>Clear chat</button>
          ) : (
            <span className="badge">Local-first AI</span>
          )}
        </div>
        <p className="hint">Ask about trips, drivers, rates, buses or a budget in plain English. Answers come from your data first; the AI wrapper only sees anonymized summaries.</p>

        {!loading && !hasData && (
          <p className="hint">No trips or drivers loaded yet. Sign in as an admin or driver to load data from the backend.</p>
        )}

        <div className="field-row single">
          <ClearInput
            value={question}
            onChange={setQuestion}
            onKeyDown={(e) => { if (e.key === 'Enter') void ask(question); }}
            placeholder="e.g. Who drove the most trips this month?"
            aria-label="Ask about trips/drivers"
          />
          <BusyButton className="primary" busy={busy} busyLabel="Thinking…" disabled={!question.trim() || busy} onClick={() => void ask(question)}>Ask</BusyButton>
        </div>

        {err && <p className="hint error" role="alert">{err}</p>}

        {history.length === 0 ? (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
            {['Falaknuma to Secunderabad bus', 'I have ₹50, I need to go to ECIL', 'Most trips', 'Which driver has the most pending rides?'].map((s) => (
              <button key={s} type="button" className="btn ghost small" onClick={() => setQuestion(s)}>
                <SparkIcon size={12} /> {s}
              </button>
            ))}
          </div>
        ) : (
          <div style={{ display: 'grid', gap: 8, maxHeight: 500, overflowY: 'auto', paddingRight: 4, marginTop: 8 }}>
            {history.map((entry) => (
              <div key={entry.id} className={`ai-entry${entry.error ? ' error' : ''}`} style={{ border: '1px solid var(--border)', borderRadius: 10, padding: 10, background: entry.error ? '#fdf0f0' : 'var(--bg)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8, marginBottom: 4 }}>
                  <span style={{ fontWeight: 700, fontSize: 13 }}>{entry.q}</span>
                  <span style={{ display: 'flex', gap: 4, alignItems: 'center', whiteSpace: 'nowrap' }}>
                    <span style={{ fontSize: 11, color: 'var(--muted)' }}>
                      {entry.pending ? 'thinking…' : entry.source === 'local' ? 'Local' : entry.source === 'transit' ? 'Transit' : entry.source === 'ai' ? 'AI' : 'Table'}
                    </span>
                    {!entry.pending && entry.a ? (
                      <button type="button" className="icon-btn" aria-label="Copy answer" title="Copy answer" onClick={() => {
                        if (navigator.clipboard?.writeText) void navigator.clipboard.writeText(entry.a).then(() => toast.success('Answer copied')).catch(() => toast.error('Could not copy'));
                        else toast.error('Could not copy');
                      }}><CopyIcon size={12} /></button>
                    ) : null}
                  </span>
                </div>
                <div style={{ whiteSpace: 'pre-wrap', fontSize: 13, marginBottom: entry.table ? 6 : 0 }}>{entry.a}</div>
                {entry.stats && entry.stats.length > 0 && (
                  <div className="ai-stats">
                    {entry.stats.map((st) => (
                      <span key={st.label} className="ai-stat"><b>{st.value}</b><small>{st.label}</small></span>
                    ))}
                  </div>
                )}
                {entry.map && (
                  <div style={{ marginTop: 6 }}>
                    <MapView controls center={entry.map.center} markers={entry.map.markers} route={entry.map.route} height={220} zoom={13} theme="warm" />
                  </div>
                )}
                {entry.table && (
                  <div style={{ marginTop: 6, overflowX: 'auto' }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                      <thead>
                        <tr>
                          {entry.table.cols.map((c) => (
                            <th key={c} style={{ textAlign: 'left', padding: 4, borderBottom: '1px solid var(--border)' }}>{c}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {entry.table.rows.map((row, ri) => (
                          <tr key={ri}>
                            {row.map((cell, ci) => (
                              <td key={ci} style={{ padding: 4, borderBottom: '1px solid var(--border)', maxWidth: 180, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{String(cell ?? '')}</td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
                {entry.suggestions && entry.suggestions.length > 0 && (
                  <div className="chip-row" style={{ marginTop: 6 }}>
                    {entry.suggestions.map((sg) => (
                      <button key={sg} type="button" className="chip" onClick={() => { setQuestion(sg); void ask(sg); }}>{sg}</button>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
