// @ts-nocheck
import { useEffect, useState } from 'react';
import { BusIcon } from '../components/Icons';
import { BusyButton } from '../components/ui';
import { askAI, askLocally } from '../lib/ai';
import { api } from '../lib/api';
import type { Tab } from '../components/BottomNav';

interface Props { onNavigate?: (t: Tab) => void }

export function AIScreen({ onNavigate }: Props) {
  const [question, setQuestion] = useState('');
  const [history, setHistory] = useState([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const [trips, setTrips] = useState([]);
  const [drivers, setDrivers] = useState([]);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const [t, d] = await Promise.all([
          api.listRides().catch(() => []),
          api.listDrivers().catch(() => [])
        ]);
        if (alive) { setTrips(t); setDrivers(d); }
      } catch {}
    })();
    return () => { alive = false; };
  }, []);

  const aiUrl = import.meta.env.VITE_AI_URL || undefined;

  const ask = async (q: string) => {
    if (!q.trim() || busy) return;
    setBusy(true); setErr('');
    const entry = { id: Date.now() + Math.random(), q, a: '', table: null, source: 'local', pending: true };
    setHistory((h) => [entry, ...h].slice(0, 30));
    try {
      const local = askLocally(q, trips, drivers);
      if (local) {
        setHistory((h) => h.map((e) => e.id === entry.id ? { ...e, ...local, pending: false } : e));
      } else {
        const res = await askAI(q, trips, drivers, aiUrl);
        setHistory((h) => h.map((e) => e.id === entry.id ? { ...e, ...res, pending: false } : e));
      }
    } catch (e: any) {
      setHistory((h) => h.map((e) => e.id === entry.id ? { ...e, a: e.message || 'Something went wrong.', error: true, pending: false } : e));
    } finally { setBusy(false); }
  };

  return (
    <div className="screen">
      <div className="card">
        <div className="trip-head">
          <h2><BusIcon size={18} /> AI Assistant</h2>
          <span className="badge">Local-first AI</span>
        </div>
        <p className="hint">Ask about trips, drivers, rates in plain English. Answers come from your data first; the AI CDN wrapper only sees anonymized trip summaries.</p>

        <div className="field-row single">
          <input
            type="text" value={question} onChange={(e) => setQuestion(e.target.value)}
            placeholder="e.g. Who drove the most trips this month? Which driver has the most pending rides?"
            aria-label="Ask about trips/drivers"
          />
          <BusyButton className="primary" busy={busy} busyLabel="Thinking…" disabled={!question.trim() || busy} onClick={() => ask(question)}>Ask</BusyButton>
        </div>

        {err && <p className="hint error" role="alert">{err}</p>}

        {history.length === 0 ? (
          <p className="hint">Try: "Who drove the most trips?", "Which driver is offline?", "Show me trips from last week", "Rate comparison between drivers"</p>
        ) : (
          <div style={{ display: 'grid', gap: 8, maxHeight: 500, overflowY: 'auto', paddingRight: 4 }}>
            {history.map((entry) => (
              <div key={entry.id} style={{ border: '1px solid var(--border)', borderRadius: 10, padding: 10, background: entry.error ? '#fdf0f0' : 'var(--bg)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 4 }}>
                  <span style={{ fontWeight: 700, fontSize: 13 }}>{entry.q}</span>
                  <span style={{ fontSize: 11, color: 'var(--muted)' }}>{entry.source === 'local' ? 'Local' : entry.source === 'ai' ? 'AI' : 'Fallback'}{entry.pending ? ' · thinking…' : ''}</span>
                </div>
                <div style={{ whiteSpace: 'pre-wrap', fontSize: 13, marginBottom: 6 }}>{entry.a}</div>
                {entry.table && (
                  <div style={{ marginTop: 6 }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                      <thead>
                        <tr>{entry.table.cols.map((c: string) => `<th style="text-align:left;padding:4px;border-bottom:1px solid var(--border)">${c}</th>`).join('')}</tr>
                      </thead>
                      <tbody>
                        {entry.table.rows.map((row: any[]) => (
                          <tr key={row.join('|')}>
                            {row.map((cell: any) => `<td style="padding:4px;border-bottom:1px solid var(--border);overflow:hidden;text-overflow:ellipsis">${cell}</td>`).join('')}
                          </tr>
                        ))}
                      </tbody>
                    </table>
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
