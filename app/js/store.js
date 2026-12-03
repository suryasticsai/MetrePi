/* Local helpers for the MetrePi app: encoding, formatting, QR links, local draft. */
(function () {
  const KEY = 'mp2.draft';
  const b64url = (obj) => btoa(unescape(encodeURIComponent(JSON.stringify(obj)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  function unb64url(s) {
    try {
      const t = s.replace(/-/g, '+').replace(/_/g, '/');
      return JSON.parse(decodeURIComponent(escape(atob(t + '==='.slice((t.length + 3) % 4)))));
    } catch (e) { return null; }
  }
  const money = (v) => `₹${Number(v || 0).toFixed(2)}`;
  const rate = (v) => `₹${Number(v || 0).toFixed(1)}`;
  const fmtTime = (s) => { s = Math.max(0, Math.floor(s)); return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; };
  const eta = (km) => Math.max(3, Math.round((Number(km) || 0) / 20 * 60));
  const when = (t) => new Date(t).toLocaleString([], { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
  const maskPhone = (p) => p ? String(p).replace(/^(\d{2})\d+(\d{4})$/, '$1•••••$2') : '••••';
  const maskVehicle = (v) => v ? String(v).slice(0, 4) + ' ••• ' + String(v).slice(-3) : '••••';

  function draft() { try { return Object.assign({ pick: null, drop: null, rate: 12, mode: 'Auto' }, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) { return { pick: null, drop: null, rate: 12, mode: 'Auto' }; } }
  function setDraft(patch) { const d = Object.assign(draft(), patch); localStorage.setItem(KEY, JSON.stringify(d)); return d; }

  /* QR / share links carry all details in the URL so scanning works without a backend. */
  function makeLink(type, payload) {
    const base = window.MetrePiApi.getAppUrl();
    return `${base}#/${type}?d=${b64url(payload)}`;
  }
  function parseScanned(text) {
    let s = String(text || '').trim();
    let d = '', type = 'invite';
    try {
      const u = new URL(s);
      const hash = u.hash.replace(/^#\/?/, '');
      type = (hash.match(/^(\w+)/) || [])[1] || 'invite';
      d = new URLSearchParams(hash.split('?')[1] || '').get('d') || '';
    } catch (e) {
      const m = s.match(/[#?]d=([^&\s]+)/); if (m) d = m[1];
      const t = s.match(/[#/](\w+)\?/); if (t) type = t[1];
    }
    const data = d ? unb64url(d) : null;
    if (data) return { type, data };
    try { return { type: 'raw', data: JSON.parse(s) }; } catch (e) { return { type: 'unknown', data: null, raw: s }; }
  }

  window.MetrePiUtil = { b64url, unb64url, money, rate, fmtTime, eta, when, maskPhone, maskVehicle, draft, setDraft, makeLink, parseScanned };
})();
