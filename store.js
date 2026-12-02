/* MetrePi local-first store (localStorage). No backend required. */
(function () {
  const KEY = 'metrepi.v1';
  const RATE = { floor: 8, ceiling: 25, start: 12, step: 0.5 };
  const clampRate = (r) => Math.min(RATE.ceiling, Math.max(RATE.floor, +Number(r).toFixed(1)));

  const defaults = {
    profile: {
      id: '', name: 'Surya Teja', phone: '', role: 'passenger', phoneVerified: true,
      emergencyContact: 'Mom', emergencyPhone: '', upiId: '', homeArea: 'Kothapet, Guntur',
      preferredRate: 13, memberSince: new Date().toISOString().slice(0, 10),
      rolePassenger: true, roleDriver: false
    },
    settings: {
      notify: true, sos: true, shareTrip: false, dark: false, night: false, locale: 'English',
      defaultRate: RATE.start, rideMode: 'Auto'
    },
    rides: [],
    driver: null
  };

  let db;
  function load() {
    if (db) return db;
    let stored = {};
    try { stored = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch (e) { stored = {}; }
    db = Object.assign({}, defaults, stored);
    db.profile = Object.assign({}, defaults.profile, stored.profile || {});
    db.settings = Object.assign({}, defaults.settings, stored.settings || {});
    db.rides = Array.isArray(stored.rides) ? stored.rides : [];
    if (!db.profile.id) { db.profile.id = uid('u'); }
    return db;
  }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(db)); } catch (e) {} }

  function uid(prefix) { return (prefix || 'id') + '_' + Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-4); }

  const S = {
    RATE, clampRate, uid,
    raw: load,
    getProfile() { return load().profile; },
    setProfile(patch) { const d = load(); d.profile = Object.assign({}, d.profile, patch); save(); return d.profile; },
    getSettings() { return load().settings; },
    setSettings(patch) { const d = load(); d.settings = Object.assign({}, d.settings, patch); save(); return d.settings; },
    getRides() { return load().rides.slice(); },
    setRides(rows) { const d = load(); d.rides = Array.isArray(rows) ? rows.slice() : []; save(); return d.rides; },
    addRide(ride) {
      const d = load();
      const rec = Object.assign({ id: uid('ride'), at: new Date().toISOString(), userId: d.profile.id }, ride);
      d.rides.unshift(rec); d.rides = d.rides.slice(0, 200); save(); return rec;
    },
    clearRides() { const d = load(); d.rides = []; save(); },
    stats() {
      const rides = load().rides;
      const totalKm = rides.reduce((a, r) => a + (Number(r.km) || 0), 0);
      const totalSpent = rides.reduce((a, r) => a + (Number(r.fare) || 0), 0);
      const avgRate = totalKm > 0 ? totalSpent / totalKm : 0;
      return { count: rides.length, totalKm: +totalKm.toFixed(1), totalSpent: +totalSpent.toFixed(2), avgRate: +avgRate.toFixed(1) };
    }
  };

  window.MetrePiStore = S;
})();
