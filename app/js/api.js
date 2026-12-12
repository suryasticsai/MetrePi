/* MetrePi app — Apps Script Web App client.
   Configure the Web App URL once in Settings; token is kept in localStorage. */
(function () {
  const URL_KEY = 'mp2.backendUrl';
  const APP_KEY = 'mp2.appUrl';
  const TOKEN_KEY = 'mp2.token';
  const USER_KEY = 'mp2.user';

  function getUrl() { return ((window.MP_BACKEND_URL || '').trim() || (localStorage.getItem(URL_KEY) || '').trim()); }
  function setUrl(v) { localStorage.setItem(URL_KEY, (v || '').trim()); }
  function getAppUrl() {
    const v = (localStorage.getItem(APP_KEY) || '').trim();
    if (v) return v;
    if (location.protocol === 'file:') return 'https://suryasticsai.github.io/MetrePi/app/';
    return location.origin + location.pathname;
  }
  function setAppUrl(v) { localStorage.setItem(APP_KEY, (v || '').trim()); }
  function getToken() { return localStorage.getItem(TOKEN_KEY) || ''; }
  function setToken(v) { if (v) localStorage.setItem(TOKEN_KEY, v); else localStorage.removeItem(TOKEN_KEY); }
  function getUser() { try { return JSON.parse(localStorage.getItem(USER_KEY) || 'null'); } catch (e) { return null; } }
  function setUser(u) { if (u) localStorage.setItem(USER_KEY, JSON.stringify(u)); else localStorage.removeItem(USER_KEY); }
  function configured() { return !!getUrl(); }

  async function call(action, payload, params) {
    if (!configured()) throw new Error('Backend URL not set. Open Settings.');
    const base = getUrl();
    const q = new URLSearchParams(Object.assign({ action }, params || {}));
    const token = getToken();
    if (token) q.set('token', token);
    // Small payloads via GET `data=` (backend parses it in doGet/doPost):
    // POST bodies can be lost across the Apps Script redirect in some browsers.
    const body = payload ? JSON.stringify(payload) : '';
    const viaQuery = !!payload && body.length <= 6000;
    if (viaQuery) q.set('data', body);
    const init = { method: payload && !viaQuery ? 'POST' : 'GET' };
    if (payload && !viaQuery) { init.headers = { 'Content-Type': 'text/plain;charset=utf-8' }; init.body = body; }
    let res, text;
    try {
      res = await fetch(base + (base.includes('?') ? '&' : '?') + q.toString(), init);
      text = await res.text();
    } catch (e) { throw new Error('Cannot reach backend. Check the URL and your connection.'); }
    let json;
    try { json = JSON.parse(text); } catch (e) { throw new Error('Backend returned non-JSON: ' + text.slice(0, 120)); }
    if (json.ok === false) throw new Error(json.error || 'Backend error');
    return json.data !== undefined ? json.data : json;
  }

  const API = {
    getUrl, setUrl, getAppUrl, setAppUrl, getToken, setToken, getUser, setUser, configured, call,
    ping: () => call('ping'),
    config: () => call('getConfig'),
    sendOtp: (email) => call('sendOtp', { email }),
    verifyOtp: (email, code, extra) => call('verifyOtp', Object.assign({ email, code }, extra || {})),
    sendOtpSignup: (p) => call('sendOtp', Object.assign({ purpose: 'signup' }, p || {})),
    sendOtpLogin: (phone) => call('sendOtp', { phone, purpose: 'login' }),
    sendOtpEmail: (email, purpose) => call('sendOtp', { email, purpose: purpose || 'login' }),
    loginWithPin: (phone, pin) => call('loginWithPin', { phone, pin }),
    loginWithOtp: (p) => call('verifyOtp', p),
    registerWithOtp: (p) => call('registerWithOtp', p),
    me: () => call('me'),
    logout: () => { setToken(''); setUser(null); },
    registerUser: (p) => call('registerUser', p),
    registerDriver: (p) => call('registerDriver', p),
    adminListDrivers: () => call('adminListDrivers'),
    listDrivers: () => call('listDrivers'),
    getPublicDriver: (driverId) => call('getPublicDriver', null, { driverId }),
    adminApprove: (id, approve, note) => call('adminApprove', { id, approve, note }),
    adminNotify: (p) => call('adminNotify', p),
    adminStats: () => call('adminStats'),
    uploadFile: (file) => new Promise((resolve, reject) => {
      if (!file) { reject(new Error('No file selected')); return; }
      const reader = new FileReader();
      reader.onload = () => {
        const raw = String(reader.result || '');
        const base64 = raw.includes(',') ? raw.split(',')[1] : raw;
        call('uploadFile', { name: file.name || 'document', mime: file.type || 'application/octet-stream', data: base64 || '' })
          .then(resolve).catch(reject);
      };
      reader.onerror = () => reject(new Error('Could not read file'));
      reader.readAsDataURL(file);
    }),
    createRide: (p) => call('createRide', p),
    getRide: (id) => call('getRide', null, { id }),
    listRides: () => call('listRides', null, { phone: localStorage.getItem('mp2.phone') || '' }),
    sendOffer: (rideId, rate, kind, qrToken) => call('sendOffer', { rideId, rate, kind, qrToken }),
    acceptOffer: (rideId, offerId, qrToken) => call('acceptOffer', { rideId, offerId, qrToken }),
    getRideOffers: (rideId) => call('getRideOffers', null, { rideId }),
    startTrip: (rideId, otp) => call('startTrip', { rideId, otp }),
    getStartOtp: (rideId, qrToken) => call('getStartOtp', null, { rideId, qrToken }),
    endTrip: (rideId, km) => call('endTrip', { rideId, km }),
    saveLocation: (p) => call('saveLocation', p),
    getLocations: (rideId) => call('getLocations', null, { rideId }),
    logEvent: (kind, p) => call('appendEvent', Object.assign({ kind }, p || {})),
    sendMessage: (p) => call('sendMessage', p),
    listMessages: (rideId) => call('listMessages', null, { rideId }),
    upiLink: (payee, amount, name) => call('upiLink', null, { payee, amount, name })
  };
  window.MetrePiApi = API;
})();
