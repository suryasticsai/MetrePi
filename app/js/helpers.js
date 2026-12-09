/* MetrePi app - pure helpers (formatting, sanitising, labels). No DOM, no state. */
(function () {
  const STATUS_LABELS = { PENDING: 'Waiting', AGREED: 'Fare agreed', IN_PROGRESS: 'On trip', COMPLETED: 'Completed', REJECTED: 'Declined', CANCELLED: 'Cancelled', APPROVED: 'Verified', BASIC: 'Basic account', OPEN: 'Open offer', ACCEPTED: 'Accepted', CLOSED: 'Closed', DRIVER_JOINED: 'Driver joined', OFFERED: 'Offered' };
  const STATUSES = ['PENDING', 'AGREED', 'IN_PROGRESS', 'COMPLETED', 'REJECTED', 'CANCELLED'];

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const statusLabel = (v) => STATUS_LABELS[String(v || '').toUpperCase()] || String(v || '');
  const has = (v) => v !== undefined && v !== null && v !== '';

  function driveThumb(url) {
    const m = String(url || '').match(/[-\w]{25,}/);
    return m ? `https://drive.google.com/thumbnail?id=${m[0]}&sz=w400` : url;
  }
  function mergeDefined(base, extra) {
    const out = Object.assign({}, base || {});
    Object.keys(extra || {}).forEach((k) => { const v = extra[k]; if (has(v)) out[k] = v; });
    return out;
  }
  function safeKm(v) {
    const n = Number(v);
    if (!isFinite(n) || n <= 0 || n > 500) return null; // a city ride is never a phone number or huge
    return n;
  }
  function safeRate(v) {
    const n = Number(v);
    return (isFinite(n) && n >= 1 && n <= 200) ? +n.toFixed(1) : null;
  }
  function safeStatus(v) { return STATUSES.indexOf(String(v)) !== -1 ? String(v) : 'PENDING'; }
  function sanitizeShare(p) {
    const o = Object.assign({}, p || {});
    o.km = safeKm(o.km);
    o.rate = safeRate(o.rate);
    o.preferredRate = safeRate(o.preferredRate);
    o.agreedRate = safeRate(o.agreedRate);
    o.status = safeStatus(o.status);
    if (!placeName(o.from)) o.from = '';
    if (!placeName(o.to)) o.to = '';
    return o;
  }
  function placeName(v) {
    const t = String(v || '').trim();
    if (!t || /^(null|undefined|nan)$/i.test(t)) return '';
    // never show a phone number as a place
    if (/^[+]?[\d\s()-]{7,15}$/.test(t)) return '';
    return t;
  }
  function placeLabel(name, lat, lng) {
    const n = placeName(name);
    if (n) return n;
    if (has(lat) && has(lng)) return `${Number(lat).toFixed(4)}, ${Number(lng).toFixed(4)}`;
    return '';
  }
  function initials(name) { return String(name || 'MP').trim().split(/\s+/).map((x) => x[0] || '').slice(0, 2).join('').toUpperCase(); }

  window.MPHelpers = { esc, statusLabel, has, driveThumb, mergeDefined, safeKm, safeRate, safeStatus, sanitizeShare, placeName, placeLabel, initials, STATUS_LABELS, STATUSES };
})();
