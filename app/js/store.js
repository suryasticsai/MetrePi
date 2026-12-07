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
  const KEYMAP = {
    kind: 'k', rideId: 'r', qrToken: 'q', from: 'f', to: 't', km: 'd', rate: 'p', etaMin: 'e',
    fare: 'x', mode: 'm', passengerName: 'u', passengerPhone: 'ph', driverId: 'di', driverName: 'dn',
    expiresAt: 'ex', createdAt: 'c', fromLat: 'fla', fromLng: 'flo', toLat: 'tla', toLng: 'tlo',
    name: 'n', phone: 'pn', vehicleNo: 'vn', vehicleModel: 'vm', vehicleType: 'vt', licenseNo: 'ln',
    idProofType: 'idt', idProofNo: 'idn', route: 'rt', mileage: 'ml', approved: 'ap', preferredRate: 'pr',
    status: 'st', photoUrl: 'pu', licenseUrl: 'lu', idUrl: 'iu', vehicleUrl: 'vu'
  };
  const REV = Object.keys(KEYMAP).reduce((a, k) => { a[KEYMAP[k]] = k; return a; }, {});

  function pack(data) {
    const out = { v: 1 };
    Object.keys(data || {}).forEach((k) => {
      const v = data[k];
      if (v === undefined || v === null || v === '') return;
      out[KEYMAP[k] || k] = v;
    });
    return out;
  }
  function unpack(data) {
    if (!data || typeof data !== 'object') return {};
    const out = {};
    Object.keys(data).forEach((k) => {
      if (k === 'v') return;
      out[REV[k] || k] = data[k];
    });
    return out;
  }

  function makeLink(type, payload) {
    const base = window.MetrePiApi.getAppUrl();
    return `${base}#/${type}?d=${b64url(pack(payload))}`;
  }

  /* Accepts a full URL, a #/route?d=code fragment, a bare code, or raw JSON. */
  function parseCode(text) {
    const raw = String(text || '').trim();
    if (!raw) return null;
    let m = raw.match(/[#?]d=([^&\s]+)/);
    if (m) return unpack(unb64url(m[1]));
    const direct = unb64url(raw);
    if (direct) return unpack(direct);
    try { return JSON.parse(raw); } catch (e) { return null; }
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
    const decoded = d ? unb64url(d) : null;
    if (decoded) return { type, data: unpack(decoded), code: d };
    try { return { type: 'raw', data: JSON.parse(s) }; } catch (e) {
      const bare = parseCode(s);
      if (bare) return { type: 'invite', data: bare, code: s };
      return { type: 'unknown', data: null, raw: s };
    }
  }

  window.MetrePiUtil = { b64url, unb64url, pack, unpack, parseCode, money, rate, fmtTime, eta, when, maskPhone, maskVehicle, draft, setDraft, makeLink, parseScanned };
})();
