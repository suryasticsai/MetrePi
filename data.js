/* MetrePi data layer.
   Local-first persistence (localStorage) + optional Google Apps Script "code.gs" backend.
   Falls back gracefully: if no backend URL is set or the call fails, the app keeps working offline. */
(function () {
  const S = window.MetrePiStore;
  const MP = window.MetrePi || (window.MetrePi = {});

  const BACKEND_KEY = 'metrepi.backendUrl';
  const CACHE_PREFIX = 'metrepi.cache.';

  /* ---------- config ---------- */
  function getBackendUrl() { return (localStorage.getItem(BACKEND_KEY) || '').trim(); }
  function setBackendUrl(u) { localStorage.setItem(BACKEND_KEY, (u || '').trim()); }
  function hasBackend() { return !!getBackendUrl(); }

  /* ---------- low-level backend (Apps Script Web App) ---------- */
  async function call(action, payload, params) {
    const url = getBackendUrl();
    if (!url) throw new Error('No backend configured');
    // Apps Script Web Apps cannot receive preflighted JSON; use text/plain + query params.
    const q = new URLSearchParams(Object.assign({ action }, params || {}));
    const init = { method: payload ? 'POST' : 'GET', headers: {} };
    if (payload) { init.headers['Content-Type'] = 'text/plain;charset=utf-8'; init.body = JSON.stringify(payload); }
    const res = await fetch(`${url}${url.includes('?') ? '&' : '?'}${q.toString()}`, init);
    const text = await res.text();
    let json; try { json = JSON.parse(text); } catch (e) { throw new Error('Bad response from backend'); }
    if (json && json.ok === false) throw new Error(json.error || 'Backend error');
    return json && json.data !== undefined ? json.data : json;
  }

  /* ---------- local cache ---------- */
  function cacheGet(k, fallback) { try { const v = localStorage.getItem(CACHE_PREFIX + k); return v ? JSON.parse(v) : fallback; } catch (e) { return fallback; } }
  function cacheSet(k, v) { try { localStorage.setItem(CACHE_PREFIX + k, JSON.stringify(v)); } catch (e) {} }

  /* ---------- sync: push local -> sheet, pull sheet -> local ---------- */
  async function syncProfile() {
    if (!hasBackend()) return null;
    const p = S.getProfile();
    try { await call('saveProfile', p); } catch (e) {}
    return p;
  }

  async function pushRide(ride) {
    if (!hasBackend()) return false;
    try { await call('appendRide', ride); return true; } catch (e) { return false; }
  }

  async function pullRides() {
    if (!hasBackend()) return null;
    try {
      const rows = await call('listRides', null, { userId: S.getProfile().id });
      if (Array.isArray(rows)) { cacheSet('rides', rows); S.setRides(rows); return rows; }
    } catch (e) {}
    return null;
  }

  async function pushEvent(kind, data) {
    if (!hasBackend()) return false;
    try { await call('appendEvent', Object.assign({ kind, at: new Date().toISOString() }, data || {})); return true; } catch (e) { return false; }
  }

  async function ping() {
    if (!hasBackend()) return false;
    try { await call('ping'); return true; } catch (e) { return false; }
  }

  MP.backend = { getBackendUrl, setBackendUrl, hasBackend, call, ping, syncProfile, pushRide, pullRides, pushEvent, cacheGet, cacheSet };
})();
