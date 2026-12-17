import { useEffect, useMemo, useState } from 'react';
import { MapView } from './MapView';
import type { MapMarker } from './MapView';
import { BusyButton, ClearInput } from './ui';
import { PinIcon, PlusIcon, SendIcon, XIcon } from './Icons';
import { toast, haptic } from '../lib/toast';
import { distanceM, distLabel, esc } from '../lib/busMap';
import {
  SERVICE_CATEGORIES, categoryMeta, ensureSeedProviders, loadProviders, addProvider,
  getChat, sendMessage, removeProvider,
} from '../lib/services';
import type { ServiceCategory, ServiceMessage, ServiceProvider } from '../lib/services';
import { DEFAULT_CENTER } from '../lib/constants';
import type { LatLng } from '../lib/types';

interface Props { center: LatLng | null }

const when = (t: number) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

/** Nearby services: local-first shop/help listings with a chat thread. */
export function ServicesNearby({ center }: Props) {
  const [providers, setProviders] = useState<ServiceProvider[]>(() => loadProviders());
  const [cat, setCat] = useState<'all' | ServiceCategory>('all');
  const [formOpen, setFormOpen] = useState(false);

  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [note, setNote] = useState('');
  const [newCat, setNewCat] = useState<ServiceCategory>('grocery');
  const [locToUse, setLocToUse] = useState<LatLng | null>(null);

  const [chatFor, setChatFor] = useState<ServiceProvider | null>(null);
  const [messages, setMessages] = useState<ServiceMessage[]>([]);
  const [draft, setDraft] = useState('');

  useEffect(() => {
    if (!center) return;
    setProviders(ensureSeedProviders({ lat: center.lat, lng: center.lng }));
  }, [center?.lat, center?.lng]); // eslint-disable-line react-hooks/exhaustive-deps

  const shown = useMemo(() => {
    const withDist = providers.map((p) => ({
      ...p,
      dist: center ? distanceM({ lat: center.lat, lon: center.lng }, { lat: p.lat, lon: p.lon }) : undefined,
    }));
    return withDist
      .filter((p) => cat === 'all' || p.category === cat)
      .sort((a, b) => (a.dist ?? 1e9) - (b.dist ?? 1e9));
  }, [providers, cat, center]);

  function createProvider() {
    if (!name.trim()) { toast.error('Name required', 'Give your service a name.'); return; }
    const at = locToUse ?? center ?? { lat: DEFAULT_CENTER.lat, lng: DEFAULT_CENTER.lng };
    addProvider({
      name: name.trim(),
      category: newCat,
      phone: phone.trim() || undefined,
      area: center ? 'Near you' : 'Hyderabad',
      lat: at.lat,
      lon: at.lng,
      note: note.trim() || 'Ask for availability and price.',
      rating: 5,
    });
    setProviders(loadProviders());
    setName(''); setPhone(''); setNote(''); setLocToUse(null); setFormOpen(false);
    toast.success('Service added', 'It is now listed near you on this device.');
    haptic();
  }

  function useGpsForListing() {
    if (!navigator.geolocation) { toast.error('Location unavailable'); return; }
    navigator.geolocation.getCurrentPosition(
      (p) => { setLocToUse({ lat: p.coords.latitude, lng: p.coords.longitude }); toast.success('Location set', 'The listing will use your GPS position.'); },
      () => toast.error('Location failed', 'Allow location or it will use the map centre.'),
      { timeout: 8000 },
    );
  }

  function openChat(p: ServiceProvider) {
    setChatFor(p);
    setMessages(getChat(p.id));
    setDraft('');
    haptic();
  }

  function send() {
    if (!chatFor || !draft.trim()) return;
    setMessages(sendMessage(chatFor.id, draft, chatFor));
    setDraft('');
  }

  const markers: MapMarker[] = shown.slice(0, 25).map((p) => {
    const meta = categoryMeta(p.category);
    return {
      id: 'svc-' + p.id,
      lat: p.lat,
      lng: p.lon,
      kind: 'pickup' as const,
      label: p.name,
      html: `<span class="svc-pin" style="background:${meta.color}">${esc(meta.label.charAt(0))}</span>`,
      popupHtml: `<div class="bus-pop">
        <div class="bus-pop-head"><span class="bus-pop-no" style="border-color:${meta.color};color:${meta.color}">${esc(meta.label.charAt(0))}</span><b>${esc(p.name)}</b></div>
        <div class="bus-pop-row"><span>Type</span><b>${esc(meta.label)}</b></div>
        <div class="bus-pop-row"><span>Note</span><b>${esc(p.note)}</b></div>
        ${p.dist != null ? `<div class="bus-pop-row"><span>From you</span><b>${distLabel(p.dist)}</b></div>` : ''}
      </div>`,
      size: [28, 28] as [number, number],
      anchor: [14, 14] as [number, number],
    };
  });

  const waLink = chatFor?.phone
    ? `https://wa.me/${chatFor.phone.replace(/\D/g, '').replace(/^(\d{10})$/, '91$1')}?text=${encodeURIComponent(messages.filter((m) => m.from === 'me').slice(-1)[0]?.text || `Hi ${chatFor.name}, I need a service.`)}`
    : '';

  return (
    <>
      <div className="card">
        <div className="trip-head">
          <h3><PinIcon size={16} /> Services near you</h3>
          <button type="button" className="btn ghost small" onClick={() => setFormOpen((v) => !v)}>
            {formOpen ? 'Close' : <><PlusIcon size={13} /> Add service</>}
          </button>
        </div>
        <p className="hint">Maid, meat shop, general store, electrician and more around your GPS. Chat to check price and availability.</p>

        {formOpen && (
          <div className="svc-form">
            <div className="field-row single">
              <ClearInput value={name} onChange={setName} placeholder="Service name (e.g. Sri Balaji Store)" aria-label="Service name" />
            </div>
            <div className="field-row single">
              <select value={newCat} onChange={(e) => setNewCat(e.target.value as ServiceCategory)} aria-label="Service category">
                {SERVICE_CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
              </select>
              <ClearInput value={phone} onChange={setPhone} placeholder="Phone (optional)" aria-label="Phone" inputMode="tel" />
            </div>
            <div className="field-row single">
              <ClearInput value={note} onChange={setNote} placeholder="What do you offer?" aria-label="Note" />
            </div>
            <div className="row">
              <button type="button" className="btn ghost small" onClick={useGpsForListing}><PinIcon size={13} /> {locToUse ? 'GPS set' : 'Use my GPS'}</button>
              <BusyButton className="primary small" onClick={createProvider}>Add listing</BusyButton>
            </div>
          </div>
        )}

        <div className="chip-row" style={{ marginTop: 8 }}>
          <button type="button" className={`chip${cat === 'all' ? ' on' : ''}`} onClick={() => setCat('all')}>All</button>
          {SERVICE_CATEGORIES.map((c) => (
            <button key={c.id} type="button" className={`chip${cat === c.id ? ' on' : ''}`} onClick={() => setCat(c.id)}>{c.label}</button>
          ))}
        </div>
      </div>

      <div className="card">
        <MapView center={center ?? DEFAULT_CENTER} markers={markers} height={250} zoom={14} theme="warm" />
        <p className="hint" style={{ fontSize: 12 }}>Pins are service listings around you. Tap one for details.</p>
      </div>

      <div className="card">
        <div className="trip-head">
          <h3>{shown.length} service{shown.length === 1 ? '' : 's'}</h3>
          <span className="badge">{center ? 'Near your GPS' : 'Hyderabad'}</span>
        </div>
        <div className="svc-list">
          {shown.length === 0 && <p className="hint">Nothing in this category yet. Add the first listing.</p>}
          {shown.map((p) => {
            const meta = categoryMeta(p.category);
            return (
              <div key={p.id} className="svc-card">
                <span className="svc-av" style={{ background: meta.color }} aria-hidden="true">{meta.label.charAt(0)}</span>
                <div className="svc-main">
                  <b>{p.name} {p.demo && <span className="badge">demo</span>} <span className="svc-rating">★ {p.rating.toFixed(1)}</span></b>
                  <span className="svc-sub">{meta.label} · {p.area}{p.dist != null ? ` · ${distLabel(p.dist)}` : ''}</span>
                  <span className="svc-note">{p.note}</span>
                </div>
                <div className="svc-actions">
                  <button type="button" className="btn ghost small" onClick={() => openChat(p)}>Chat</button>
                  {p.phone && <a className="btn ghost small" href={`tel:${p.phone}`}>Call</a>}
                  {!p.demo && <button type="button" className="icon-btn" aria-label={`Remove ${p.name}`} onClick={() => { removeProvider(p.id); setProviders(loadProviders()); toast.info('Listing removed'); }}><XIcon size={13} /></button>}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {chatFor && (
        <div className="sheet-backdrop" onClick={() => setChatFor(null)}>
          <div className="sheet" role="dialog" aria-label={`Chat with ${chatFor.name}`} onClick={(e) => e.stopPropagation()}>
            <div className="sheet-head">
              <span className="svc-av" style={{ background: categoryMeta(chatFor.category).color }}>{categoryMeta(chatFor.category).label.charAt(0)}</span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <b>{chatFor.name}</b>
                <div className="hint" style={{ margin: 0, fontSize: 11 }}>{categoryMeta(chatFor.category).label} · auto-replies on this device</div>
              </div>
              <button type="button" className="icon-btn" aria-label="Close chat" onClick={() => setChatFor(null)}><XIcon size={15} /></button>
            </div>
            <div className="chat-log">
              {messages.length === 0 && <p className="hint">Ask for price, availability or delivery. Replies are generated locally until a real provider is connected.</p>}
              {messages.map((m) => (
                <div key={m.id} className={`msg ${m.from === 'me' ? 'me' : ''}`}>
                  <span className="msg-av">{m.from === 'me' ? 'You' : 'S'}</span>
                  <div className="msg-body">
                    <div className="msg-who">{m.from === 'me' ? 'You' : chatFor.name}</div>
                    <div className={`bubble ${m.from === 'me' ? 'me' : 'them'}`}>{m.text}</div>
                    <div className="msg-time">{when(m.at)}</div>
                  </div>
                </div>
              ))}
            </div>
            <div className="chat-input">
              <ClearInput
                value={draft}
                onChange={setDraft}
                onKeyDown={(e) => { if (e.key === 'Enter') send(); }}
                placeholder="Ask for price, availability…"
                aria-label="Message"
              />
              <button type="button" className="btn primary" aria-label="Send" disabled={!draft.trim()} onClick={send}><SendIcon size={15} /></button>
            </div>
            {waLink && <a className="btn ghost small" href={waLink} target="_blank" rel="noreferrer">Continue on WhatsApp</a>}
          </div>
        </div>
      )}
    </>
  );
}
