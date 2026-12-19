import { useCallback, useEffect, useMemo, useState } from 'react';
import { MapView } from './MapView';
import type { MapMarker } from './MapView';
import { BusyButton, ClearInput } from './ui';
import { PinIcon, PlusIcon, SendIcon, XIcon, WalletIcon, SparkIcon } from './Icons';
import { toast, haptic } from '../lib/toast';
import { distanceM, distLabel, esc, livePinHtml } from '../lib/busMap';
import {
  SERVICE_CATEGORIES, categoryMeta, loadProviders, addProvider, getChat, sendMessage, removeProvider,
  canSync, mergeProviders, fetchRemoteProviders, fetchInternetProviders, publishProvider,
  fetchRemoteMessages, postRemoteMessage, requestBooking, fetchBookings, updateBooking, suggestForCategory, serviceGlyph,
} from '../lib/services';
import type { ServiceCategory, ServiceMessage, ServiceProvider, ServiceBooking } from '../lib/services';
import { DEFAULT_CENTER } from '../lib/constants';
import { getUser } from '../lib/api';
import { askCallAI } from '../lib/ai';
import type { LatLng } from '../lib/types';

interface Props { center: LatLng | null }

const when = (t: number) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const STATUS_LABEL: Record<string, string> = { requested: 'Requested', accepted: 'Accepted', declined: 'Declined', completed: 'Completed', cancelled: 'Cancelled' };

/** Nearby services: live OSM places + shared backend listings + local chat/bookings. */
export function ServicesNearby({ center }: Props) {
  const [providers, setProviders] = useState<ServiceProvider[]>(() => loadProviders());
  const [web, setWeb] = useState<ServiceProvider[]>([]);
  const [webBusy, setWebBusy] = useState(false);
  const [showWeb, setShowWeb] = useState(true);
  const [cat, setCat] = useState<'all' | ServiceCategory>('all');
  const [formOpen, setFormOpen] = useState(false);
  const [synced, setSynced] = useState(false);

  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [note, setNote] = useState('');
  const [newCat, setNewCat] = useState<ServiceCategory>('grocery');
  const [indicators, setIndicators] = useState<string[]>([]);
  const [aiBusy, setAiBusy] = useState(false);
  const [locToUse, setLocToUse] = useState<LatLng | null>(null);

  const [chatFor, setChatFor] = useState<ServiceProvider | null>(null);
  const [messages, setMessages] = useState<ServiceMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [bookingAmount, setBookingAmount] = useState('');
  const [bookingNote, setBookingNote] = useState('');
  const [bookings, setBookings] = useState<ServiceBooking[]>([]);
  const [creating, setCreating] = useState(false);
  const [bookingBusy, setBookingBusy] = useState(false);

  const me = getUser();

  const refreshProviders = useCallback(async () => {
    const local = loadProviders();
    try {
      const remote = await fetchRemoteProviders();
      if (remote.length) setSynced(true);
      setProviders(mergeProviders(local, remote));
    } catch { setProviders(local); }
  }, []);

  useEffect(() => { void refreshProviders(); }, [refreshProviders]);

  // Real nearby places from OpenStreetMap for the selected category.
  useEffect(() => {
    if (!center) return;
    let alive = true;
    setWebBusy(true);
    fetchInternetProviders({ lat: center.lat, lng: center.lng }, cat)
      .then((list) => { if (alive) setWeb(list); })
      .catch(() => { /* offline */ })
      .finally(() => { if (alive) setWebBusy(false); });
    return () => { alive = false; };
  }, [center?.lat, center?.lng, cat]);

  // Smart form hints when the category changes.
  useEffect(() => {
    const s = suggestForCategory(newCat);
    setNote((n) => (n.trim() ? n : s.note));
    setIndicators([]);
  }, [newCat]);

  useEffect(() => {
    if (!canSync()) return;
    fetchBookings().then(setBookings).catch(() => { /* backend may be older */ });
  }, [chatFor]);

  // Poll a shared chat thread while it is open.
  useEffect(() => {
    if (chatFor?.source !== 'backend') return;
    let alive = true;
    const load = async () => {
      try { const m = await fetchRemoteMessages(chatFor.id); if (alive) setMessages(m); } catch { /* keep last */ }
    };
    void load();
    const t = window.setInterval(() => void load(), 10000);
    return () => { alive = false; window.clearInterval(t); };
  }, [chatFor]);

  const shown = useMemo(() => {
    const merged = showWeb ? mergeProviders(providers, web) : providers;
    const withDist = merged.map((p) => ({
      ...p,
      dist: center ? distanceM({ lat: center.lat, lon: center.lng }, { lat: p.lat, lon: p.lon }) : undefined,
    }));
    return withDist
      .filter((p) => cat === 'all' || p.category === cat)
      .sort((a, b) => (a.dist ?? 1e9) - (b.dist ?? 1e9));
  }, [providers, web, showWeb, cat, center]);

  function toggleIndicator(ind: string) {
    setIndicators((x) => (x.includes(ind) ? x.filter((y) => y !== ind) : [...x, ind]));
  }

  async function askAiIndicators() {
    setAiBusy(true);
    try {
      const text = await askCallAI(
        `A service listing for a ${categoryMeta(newCat).label} in Hyderabad, India. ` +
        `Suggest 4 short indicator tags a customer would care about (max 3 words each). ` +
        `Reply with ONLY the tags separated by commas, no explanation.`,
      );
      const tags = text.split(/[,\n]/).map((s) => s.replace(/^[-*\d.\s]+/, '').trim()).filter((s) => s && s.length <= 28).slice(0, 6);
      if (!tags.length) throw new Error('No suggestions');
      setIndicators((x) => Array.from(new Set([...x, ...tags])));
      toast.success('AI added indicators', tags.join(', '));
    } catch (e) {
      toast.info('AI suggestions unavailable', e instanceof Error ? e.message : 'Using the built-in hints.');
    } finally { setAiBusy(false); }
  }

  async function createProvider() {
    if (!name.trim()) { toast.error('Name required', 'Give your service a name.'); return; }
    setCreating(true);
    const at = locToUse ?? center ?? { lat: DEFAULT_CENTER.lat, lng: DEFAULT_CENTER.lng };
    const payload = {
      name: name.trim(), category: newCat, phone: phone.trim() || undefined,
      area: center ? 'Near you' : 'Hyderabad', lat: at.lat, lon: at.lng,
      note: note.trim() || suggestForCategory(newCat).note,
      indicators,
    };
    if (canSync()) {
      try {
        const remote = await publishProvider(payload);
        if (remote) {
          setProviders((prev) => mergeProviders(prev, [remote]));
          setSynced(true);
          setName(''); setPhone(''); setNote(''); setIndicators([]); setLocToUse(null); setFormOpen(false);
          toast.success('Service shared', 'Everyone can now see it near you.');
          haptic();
          setCreating(false);
          return;
        }
      } catch (e) {
        toast.info('Saved on this device', e instanceof Error ? e.message : 'Backend unavailable.');
      }
    }
    addProvider({ ...payload, rating: 5 });
    setProviders(loadProviders());
    setName(''); setPhone(''); setNote(''); setIndicators([]); setLocToUse(null); setFormOpen(false);
    toast.success('Service added', 'Saved on this device (sign in to share it).');
    haptic();
    setCreating(false);
  }

  function useGpsForListing() {
    if (!navigator.geolocation) { toast.error('Location unavailable'); return; }
    navigator.geolocation.getCurrentPosition(
      (p) => { setLocToUse({ lat: p.coords.latitude, lng: p.coords.longitude }); toast.success('Location set', 'The listing will use your GPS position.'); },
      () => toast.error('Location failed', 'Allow location or it will use the map centre.'),
      { timeout: 8000 },
    );
  }

  async function openChat(p: ServiceProvider) {
    setChatFor(p);
    setDraft('');
    setBookingAmount('');
    setBookingNote('');
    haptic();
    if (p.source === 'backend') {
      setMessages([]);
      try { setMessages(await fetchRemoteMessages(p.id)); } catch { /* shown empty */ }
    } else {
      setMessages(getChat(p.id));
    }
  }

  async function send() {
    if (!chatFor || !draft.trim()) return;
    const text = draft;
    setDraft('');
    if (chatFor.source === 'backend') {
      try { setMessages(await postRemoteMessage(chatFor.id, text)); }
      catch (e) { toast.error('Could not send', e instanceof Error ? e.message : 'Sign in to chat.'); setDraft(text); }
    } else {
      setMessages(sendMessage(chatFor.id, text, chatFor));
    }
  }

  async function book() {
    if (!chatFor) return;
    setBookingBusy(true);
    const amount = Number(bookingAmount) || 0;
    try {
      const b = await requestBooking(chatFor, amount, bookingNote);
      if (!b) { toast.info('Sign in to book', 'Bookings go through the shared backend.'); return; }
      setBookings(await fetchBookings());
      toast.success('Booking requested', `${b.serviceName} · ${STATUS_LABEL[b.status] || b.status}`);
      if (b.upiLink) window.open(b.upiLink, '_blank');
      else toast.info('No UPI on this listing', 'Pay the provider directly when they accept.');
    } catch (e) {
      toast.error('Booking failed', e instanceof Error ? e.message : 'Try again.');
    } finally { setBookingBusy(false); }
  }

  async function actOnBooking(b: ServiceBooking, status: string) {
    try {
      await updateBooking(b.id, status);
      setBookings(await fetchBookings());
      toast.success('Booking ' + (STATUS_LABEL[status] || status).toLowerCase(), b.serviceName);
    } catch (e) {
      toast.error('Could not update', e instanceof Error ? e.message : 'Try again.');
    }
  }

  const markers: MapMarker[] = shown
    .filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lon) && p.lat !== 0 && p.lon !== 0)
    .slice(0, 30)
    .map((p) => {
      const meta = categoryMeta(p.category);
      return {
        id: 'svc-' + p.id,
        lat: p.lat,
        lng: p.lon,
        kind: 'pickup' as const,
        label: p.name,
        html: `<span class="svc-pin" style="background:${meta.color}">${serviceGlyph(p.category)}<i class="svc-src ${p.source || 'local'}"></i></span>`,
        popupHtml: `<div class="bus-pop">
          <div class="bus-pop-head"><span class="bus-pop-no" style="border-color:${meta.color};color:${meta.color}">${esc(meta.label.charAt(0))}</span><b>${esc(p.name)}</b></div>
          <div class="bus-pop-row"><span>Type</span><b>${esc(meta.label)}</b></div>
          <div class="bus-pop-row"><span>Note</span><b>${esc(p.note)}</b></div>
          ${p.dist != null ? `<div class="bus-pop-row"><span>From you</span><b>${distLabel(p.dist)}</b></div>` : ''}
          ${p.source === 'backend' ? '<div class="bus-pop-row"><span>Shared</span><b>Yes</b></div>' : p.source === 'osm' ? '<div class="bus-pop-row"><span>Source</span><b>OpenStreetMap</b></div>' : ''}
        </div>`,
        size: [28, 28] as [number, number],
        anchor: [14, 14] as [number, number],
      };
    });

  const waLink = chatFor?.phone
    ? `https://wa.me/${chatFor.phone.replace(/\D/g, '').replace(/^(\d{10})$/, '91$1')}?text=${encodeURIComponent(messages.filter((m) => m.from === 'me').slice(-1)[0]?.text || `Hi ${chatFor.name}, I need a service.`)}`
    : '';

  const hints = suggestForCategory(newCat);

  return (
    <>
      <div className="card">
        <div className="trip-head">
          <h3><PinIcon size={16} /> Services near you</h3>
          <button type="button" className="btn ghost small" onClick={() => setFormOpen((v) => !v)}>
            {formOpen ? 'Close' : <><PlusIcon size={13} /> Add service</>}
          </button>
        </div>
        <p className="hint">
          Real places around your GPS from OpenStreetMap, plus shared listings.
          {synced ? ' Shared listings are live.' : ' Sign in to share listings and chat with providers.'}
        </p>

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
              <ClearInput value={note} onChange={setNote} placeholder={hints.note} aria-label="Note" />
            </div>
            <div className="indicator-pick">
              <div className="crowd-label" style={{ fontSize: 11 }}>Indicators <span className="hint" style={{ margin: 0, fontSize: 11 }}>tap to add</span></div>
              <div className="chip-row">
                {Array.from(new Set([...hints.indicators, ...indicators])).map((ind) => (
                  <button key={ind} type="button" className={`chip${indicators.includes(ind) ? ' on' : ''}`} onClick={() => toggleIndicator(ind)}>{ind}</button>
                ))}
                <button type="button" className="chip" onClick={() => void askAiIndicators()} disabled={aiBusy}>
                  <SparkIcon size={12} /> {aiBusy ? 'AI thinking…' : 'AI suggest'}
                </button>
              </div>
            </div>
            <div className="row">
              <button type="button" className="btn ghost small" onClick={useGpsForListing}><PinIcon size={13} /> {locToUse ? 'GPS set' : 'Use my GPS'}</button>
              <BusyButton className="primary small" busy={creating} busyLabel="Saving…" onClick={() => void createProvider()}>Add listing</BusyButton>
            </div>
          </div>
        )}

        <div className="chip-row" style={{ marginTop: 8 }}>
          <button type="button" className={`chip${cat === 'all' ? ' on' : ''}`} onClick={() => setCat('all')}>All</button>
          {SERVICE_CATEGORIES.map((c) => (
            <button key={c.id} type="button" className={`chip${cat === c.id ? ' on' : ''}`} onClick={() => setCat(c.id)}>{c.label}</button>
          ))}
          <button type="button" className={`chip${showWeb ? ' on' : ''}`} aria-pressed={showWeb} onClick={() => setShowWeb((v) => !v)}>Web places</button>
        </div>
      </div>

      <div className="card">
        {webBusy && <div className="thin-progress" aria-hidden="true" />}
        <MapView
          controls
          onRefresh={() => { void refreshProviders(); }}
          center={center ?? DEFAULT_CENTER}
          markers={[
            ...(center ? [{ id: 'me', lat: center.lat, lng: center.lng, kind: 'pickup' as const, label: 'You are here', html: livePinHtml(), size: [30, 30] as [number, number], anchor: [15, 15] as [number, number] }] : []),
            ...markers,
          ]}
          height={260}
          zoom={15}
          theme="warm"
          autoFit={false}
        />
        <p className="hint" style={{ fontSize: 12 }}>
          Pins are service listings around you{webBusy ? ' · loading web places…' : ''}. Tap one for details.
        </p>
        <div className="map-legend">
          <span><i className="lg-svc osm" /> OpenStreetMap place</span>
          <span><i className="lg-svc backend" /> Shared listing</span>
          <span><i className="lg-svc local" /> On this device</span>
          <span><i className="lg-me" /> You</span>
        </div>
      </div>

      <div className="card">
        <div className="trip-head">
          <h3>{shown.length} service{shown.length === 1 ? '' : 's'}</h3>
          <span className="badge">{synced ? 'Shared' : center ? 'Near your GPS' : 'Hyderabad'}</span>
        </div>
        <div className="svc-list">
          {shown.length === 0 && <p className="hint">Nothing in this category yet. Add the first listing.</p>}
          {shown.map((p) => {
            const meta = categoryMeta(p.category);
            return (
              <div key={(p.source || 'local') + '-' + p.id} className="svc-card">
                <span className="svc-av" style={{ background: meta.color }} aria-hidden="true" dangerouslySetInnerHTML={{ __html: serviceGlyph(p.category) }} />
                <div className="svc-main">
                  <b>
                    {p.name}
                    {p.source === 'backend' && <span className="badge">shared</span>}
                    {p.source === 'osm' && <span className="badge">OSM</span>}
                    {p.rating > 0 && <span className="svc-rating">★ {p.rating.toFixed(1)}</span>}
                  </b>
                  <span className="svc-sub">{meta.label} · {p.area}{p.dist != null ? ` · ${distLabel(p.dist)}` : ''}</span>
                  <span className="svc-note">{p.note}</span>
                  {p.indicators && p.indicators.length > 0 && (
                    <span className="svc-tags">{p.indicators.slice(0, 5).map((i) => <span key={i} className="svc-tag">{i}</span>)}</span>
                  )}
                </div>
                <div className="svc-actions">
                  <button type="button" className="btn ghost small" onClick={() => void openChat(p)}>Chat</button>
                  {p.phone && <a className="btn ghost small" href={`tel:${p.phone}`}>Call</a>}
                  {p.source === 'local' && <button type="button" className="icon-btn" aria-label={`Remove ${p.name}`} onClick={() => { removeProvider(p.id); setProviders(loadProviders()); toast.info('Listing removed'); }}><XIcon size={13} /></button>}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {bookings.length > 0 && (
        <div className="card">
          <div className="trip-head">
            <h3><WalletIcon size={16} /> Service bookings</h3>
            <button type="button" className="btn ghost small" onClick={() => { void fetchBookings().then(setBookings).catch(() => {}); }}>Refresh</button>
          </div>
          {bookings.map((b) => {
            const owner = me && b.ownerId === me.id;
            const mine = me && b.userId === me.id;
            return (
              <div key={b.id} className="booking-row">
                <div style={{ flex: 1, minWidth: 0 }}>
                  <b>{b.serviceName}</b>
                  <div className="svc-sub">{STATUS_LABEL[b.status] || b.status}{b.amount ? ` · ₹${b.amount}` : ''} · {new Date(b.createdAt).toLocaleDateString()}</div>
                </div>
                <div className="booking-actions">
                  {owner && b.status === 'requested' && <button type="button" className="btn ghost small" onClick={() => void actOnBooking(b, 'accepted')}>Accept</button>}
                  {owner && b.status === 'requested' && <button type="button" className="btn ghost small" onClick={() => void actOnBooking(b, 'declined')}>Decline</button>}
                  {owner && b.status === 'accepted' && <button type="button" className="btn ghost small" onClick={() => void actOnBooking(b, 'completed')}>Complete</button>}
                  {mine && b.status === 'requested' && <button type="button" className="btn ghost small" onClick={() => void actOnBooking(b, 'cancelled')}>Cancel</button>}
                  {mine && b.upiLink && b.status !== 'cancelled' && <a className="btn primary small" href={b.upiLink}>Pay</a>}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {chatFor && (
        <div className="sheet-backdrop" onClick={() => setChatFor(null)}>
          <div className="sheet" role="dialog" aria-label={`Chat with ${chatFor.name}`} onClick={(e) => e.stopPropagation()}>
            <div className="sheet-head">
              <span className="svc-av" style={{ background: categoryMeta(chatFor.category).color }} dangerouslySetInnerHTML={{ __html: serviceGlyph(chatFor.category) }} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <b>{chatFor.name}</b>
                <div className="hint" style={{ margin: 0, fontSize: 11 }}>
                  {categoryMeta(chatFor.category).label} · {chatFor.source === 'backend' ? 'Shared chat' : 'Auto-replies on this device'}
                </div>
              </div>
              <button type="button" className="icon-btn" aria-label="Close chat" onClick={() => setChatFor(null)}><XIcon size={15} /></button>
            </div>
            <div className="chat-log">
              {messages.length === 0 && <p className="hint">Ask for price, availability or delivery.</p>}
              {messages.map((m) => (
                <div key={m.id} className={`msg ${m.from === 'me' ? 'me' : ''}`}>
                  <span className="msg-av">{m.from === 'me' ? 'You' : (m.fromName || 'S').charAt(0)}</span>
                  <div className="msg-body">
                    <div className="msg-who">{m.from === 'me' ? 'You' : m.fromName || chatFor.name}</div>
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
                onKeyDown={(e) => { if (e.key === 'Enter') void send(); }}
                placeholder="Ask for price, availability…"
                aria-label="Message"
              />
              <button type="button" className="btn primary" aria-label="Send" disabled={!draft.trim()} onClick={() => void send()}><SendIcon size={15} /></button>
            </div>

            {chatFor.source === 'backend' && (
              <div className="booking-box">
                <div className="crowd-label">Book this service</div>
                <div className="field-row single">
                  <input type="number" min={0} value={bookingAmount} onChange={(e) => setBookingAmount(e.target.value)} placeholder="Amount ₹ (optional)" aria-label="Booking amount" />
                  <input value={bookingNote} onChange={(e) => setBookingNote(e.target.value)} placeholder="When / what" aria-label="Booking note" />
                  <BusyButton className="primary small" busy={bookingBusy} busyLabel="Booking…" onClick={() => void book()}>Request</BusyButton>
                </div>
                <p className="hint" style={{ fontSize: 11 }}>The provider accepts or declines; if they have UPI you can pay from the booking card.</p>
              </div>
            )}

            {waLink && <a className="btn ghost small" href={waLink} target="_blank" rel="noreferrer">Continue on WhatsApp</a>}
          </div>
        </div>
      )}
    </>
  );
}
