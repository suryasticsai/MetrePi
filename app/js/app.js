/* MetrePi real app — client logic. Backend: code.gs (Apps Script Web App). */
(function () {
  const API = window.MetrePiApi;
  const U = window.MetrePiUtil;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.prototype.slice.call(r.querySelectorAll(s));
  const view = $('#view');
  const toastEl = $('#toast');

  const S = {
    user: API.getUser(),
    draft: U.draft(),
    map: null,
    pick: null,
    drop: null,
    markers: {},
    target: 'drop',
    suggestions: [],
    scan: null,
    watchId: null,
    poll: null,
    activeRide: null,
    negotiateRide: null,
    otpFor: null,
    conn: null
  };
  const GUNTUR = [16.3067, 80.4365];
  let timers = [];

  const H = window.MPHelpers || {};
  const { esc, statusLabel, has, driveThumb, mergeDefined, safeKm, safeRate, safeStatus, sanitizeShare, placeName, placeLabel, initials } = H;
  const myPhone = () => (S.user && S.user.phone) || localStorage.getItem('mp2.phone') || '';
  const isDriver = () => !!(S.user && (S.user.role === 'driver' || S.user.role === 'admin') && S.user.status === 'APPROVED');
  const isAdmin = () => !!(S.user && S.user.role === 'admin');
  function toast(msg) { toastEl.textContent = msg; toastEl.classList.add('show'); clearTimeout(toast._t); toast._t = setTimeout(() => toastEl.classList.remove('show'), 2800); }
  function stopTimers() { timers.forEach(clearInterval); timers = []; }
  function every(ms, fn) { const t = setInterval(fn, ms); timers.push(t); return t; }
  function skeletonHTML() {
    return `<div class="skeleton">
      <div class="sk-card"><div class="sk-line w40"></div><div class="sk-line"></div><div class="sk-line w70"></div></div>
      <div class="sk-card"><div class="sk-line w30"></div><div class="sk-line"></div><div class="sk-line w50"></div></div>
      <div class="sk-card"><div class="sk-line w60"></div><div class="sk-line"></div></div>
    </div>`;
  }
  function startProgress() { /* no top loader; silent */ }
  function finishProgress() { const p = $('#progress'); if (p) p.classList.remove('active'); }
  function applyTheme() { document.documentElement.dataset.theme = localStorage.getItem('mp2.theme') || 'light'; }
  function getNotifs() { try { return JSON.parse(localStorage.getItem('mp2.notifications') || '[]'); } catch (e) { return []; } }
  function pushNotification(title, body) {
    const list = getNotifs(); list.unshift({ title, body, at: Date.now() }); localStorage.setItem('mp2.notifications', JSON.stringify(list.slice(0, 30)));
    const dot = $('#notifDot'); if (dot) dot.hidden = false;
    const box = $('#notifList');
    if (box) box.innerHTML = getNotifs().map((n) => `<div class="notif-item"><div class="t">${esc(n.title)}</div><div class="s">${esc(n.body)}</div><div class="when">${U.when(n.at)}</div></div>`).join('') || '<p class="muted" style="font-size:13px">No new notifications.</p>';
  }
  function avatarMenuHTML() {
    const dark = localStorage.getItem('mp2.theme') === 'dark';
    const rides = S.user ? [] : [];
    return `<div class="menu-title">${esc(S.user ? S.user.name || 'Account' : 'Guest')}</div>
      <div class="menu-sub">${esc(S.user ? S.user.role + ' · ' + S.user.status : 'QR works without login')}</div>
      <div class="menu-row"><span>Spent</span><b>—</b></div>
      <div class="menu-row"><span>Income</span><b>—</b></div>
      <label class="menu-row"><span>Dark / light</span><label class="switch"><input type="checkbox" data-act="toggle-dark" ${dark ? 'checked' : ''}><span></span></label></label>
      <button class="menu-btn" data-act="signout">Sign out</button>`;
  }
  function updateConnChip() {
    const el = $('#connChip');
    if (!el) return;
    const state = S.conn === true ? 'ok' : S.conn === false ? 'off' : 'wait';
    el.dataset.state = state;
    el.querySelector('span').textContent = state === 'ok' ? 'Connected' : state === 'off' ? 'Offline' : 'Connecting…';
  }
  async function checkBackend() {
    if (!API.configured()) { S.conn = false; updateConnChip(); return; }
    try { await API.ping(); S.conn = true; } catch (e) { S.conn = false; }
    updateConnChip();
  }
  function shareHTML(link) {
    return `<div class="grid" style="grid-template-columns:1fr 1fr;gap:8px;margin-top:10px">
      <button class="btn btn-ghost btn-sm" data-act="share-copy" data-link="${esc(link)}">Copy link</button>
      <button class="btn btn-ghost btn-sm" data-act="share-wa" data-link="${esc(link)}">WhatsApp</button>
      <button class="btn btn-ghost btn-sm" data-act="share-native" data-link="${esc(link)}" style="grid-column:1/-1">Share…</button>
    </div>`;
  }
  function stopScan() { if (S.scan) { try { S.scan.stop().catch(() => {}).finally(() => { try { S.scan.clear(); } catch (e) {} }); } catch (e) {} S.scan = null; } }
  function stopTracking() { if (S.watchId != null) { navigator.geolocation && navigator.geolocation.clearWatch(S.watchId); S.watchId = null; } }

  function parseRoute() {
    const raw = (location.hash || '#/home').slice(1);
    const i = raw.indexOf('?');
    const path = ((i < 0 ? raw : raw.slice(0, i)).replace(/^\/+/, '') || 'home');
    return { path, q: new URLSearchParams(i < 0 ? '' : raw.slice(i + 1)) };
  }
  const pages = { home: renderHome, map: renderMap, scan: renderScan, requests: renderRequests, ride: renderRide, auth: renderAuth, admin: renderAdmin, profile: renderProfile, settings: renderSettings, invite: renderInvite, driver: renderDriver, about: renderAbout, register: renderRegister, verify: renderVerify, welcome: renderWelcome };
  async function go() {
    startProgress();
    applyTheme();
    stopTimers(); stopScan(); stopTracking();
    const r = parseRoute();
    const fn = pages[r.path] || renderHome;
    document.querySelectorAll('[data-nav]').forEach((a) => a.classList.toggle('active', a.dataset.nav === r.path));
    updateConnChip();
    $('#roleChip').hidden = !S.user;
    $('#roleChip').textContent = S.user ? `${S.user.role === 'driver' ? 'Driver' : S.user.role === 'admin' ? 'Admin' : 'Passenger'} · ${statusLabel(S.user.status)}` : '';
    const topAv = $('#topAvatar');
    if (topAv) {
      if (S.user) { topAv.hidden = false; topAv.textContent = (S.user.name || 'MP').slice(0, 2).toUpperCase(); topAv.dataset.act = 'toggle-avatar'; topAv.className = 'avatar'; topAv.title = 'Account'; }
      else { topAv.hidden = false; topAv.textContent = 'Login'; topAv.dataset.act = 'login-link'; topAv.className = 'btn btn-ghost'; topAv.title = 'Login'; }
    }
    let rendered = false;
    const sk = setTimeout(() => { if (!rendered) view.innerHTML = skeletonHTML(); }, 140);
    try {
      view.innerHTML = await fn(r.q);
    } catch (e) {
      view.innerHTML = `<section class="card"><h3>Could not load</h3><p class="muted">${esc(e.message)}</p><a class="btn btn-primary" href="#/settings">Check setup</a></section>`;
    } finally { rendered = true; clearTimeout(sk); }
    view.focus({ preventScroll: true });
    window.scrollTo(0, 0);
    try { bindView(r.path, r.q); } catch (e) { /* binding issues must not hide the UI */ }
    every(1000, tickCountdowns);
    try { if (window.lucide) { lucide.createIcons(); } } catch (e) {}
    finishProgress();
  }
  const nav = (p) => { location.hash = '#/' + p; if (parseRoute().path === p) go(); };
  function tickCountdowns() {
    $$('[data-deadline]').forEach((el) => {
      const deadline = Number(el.dataset.deadline) || 0;
      if (!deadline) return;
      const left = Math.ceil((deadline - Date.now()) / 1000);
      el.textContent = left > 0 ? U.fmtTime(left) : '';
      if (left <= 0) { const row = el.closest('.otp-resend'); if (row) row.innerHTML = '<a class="link" href="#" data-act="restart-countdown">Resend OTP</a>'; }
    });
  }

  /* ---------------- Shared pieces ---------------- */
  function setupBanner() {
    if (API.configured()) return '';
    return `<section class="card" style="border-color:#ffd9a8;background:#fff9ee;margin-bottom:14px">
      <h3>⚙️ Connect your backend</h3><p class="muted" style="font-size:14px;margin:6px 0 10px">This app stores accounts, rides and KYC in Google Sheets + Drive. Your administrator configures the backend via GitHub Actions; it is not shown here.</p>
      <a class="btn btn-primary" href="#/settings">Open Settings</a></section>`;
  }
  function meterHTML(km, rate, extra) {
    return `<div class="meter"><div class="meter-head">Distance × Price = Estimate</div>
      <div class="meter-row">
        <div class="meter-cell"><span>Distance</span><b>${Number(km || 0).toFixed(1)} km</b></div><div class="meter-op">×</div>
        <div class="meter-cell"><span>Price</span><b>${U.rate(rate)}/km</b></div><div class="meter-op">=</div>
        <div class="meter-cell meter-total"><span>Estimate</span><b>${U.money(Number(km || 0) * Number(rate || 0))}</b></div>
      </div>
      <div class="rate-scale" style="margin-top:10px"><span>ETA ${U.eta(km)} min</span><span>Time × Price: ${U.eta(km)} min · ${U.money(Number(km || 0) * Number(rate || 0))}</span></div>
      ${extra || ''}</div>`;
  }
  function deadlineHTML(ts) { return `<span class="timer" data-deadline="${Number(ts) || 0}">${U.fmtTime(((Number(ts) || 0) - Date.now()) / 1000)}</span>`; }


  function shareHeaderHTML(p, kind) {
    const who = kind === 'driver' ? (p.name || (p.driver && p.driver.name) || 'Driver') : (p.passengerName || 'Passenger');
    const sub = kind === 'driver'
      ? [p.vehicleType, p.route].filter(has).join(' · ')
      : [p.mode || 'Auto', has(p.km) ? Number(p.km).toFixed(1) + ' km' : ''].filter(has).join(' · ');
    const rateV = kind === 'driver' ? (safeRate(p.preferredRate) || safeRate(p.rate)) : safeRate(p.rate);
    return `<div class="share-head">
      <div class="share-av">${esc(initials(who))}</div>
      <div style="flex:1;min-width:0"><h2>${esc(who)}</h2><div class="muted">${esc(sub || (kind === 'driver' ? 'Driver profile' : 'Ride request'))}</div></div>
      ${rateV ? `<span class="pill">${U.rate(rateV)}/km</span>` : ''}
    </div>`;
  }

  function routeCardHTML(p) {
    if (!placeLabel(p.from, p.fromLat, p.fromLng) && !placeLabel(p.to, p.toLat, p.toLng)) return '';
    return `<div class="route-card">
      <div class="route-row"><i class="dot start"></i><div><div class="route-k">Pickup</div><div class="route-v">${esc(placeLabel(p.from, p.fromLat, p.fromLng) || 'Pickup not shared')}</div></div></div>
      <div class="route-line"></div>
      <div class="route-row"><i class="dot end"></i><div><div class="route-k">Drop</div><div class="route-v">${esc(placeLabel(p.to, p.toLat, p.toLng) || 'Drop not shared')}</div></div></div>
    </div>`;
  }

  function statsChipsHTML(p) {
    const km = safeKm(p.km);
    const rateV = safeRate(p.rate) || safeRate(p.preferredRate);
    const total = km != null && rateV != null ? km * rateV : null;
    const items = [];
    if (km != null) { items.push(['Distance', km.toFixed(1) + ' km']); items.push(['Time', U.eta(km) + ' min']); }
    if (rateV != null) items.push(['Per km', U.rate(rateV)]);
    if (total != null) items.push(['Total', U.money(total)]);
    if (!items.length) return '';
    return `<div class="stat-chips">${items.map(([k, v]) => `<div><b>${v}</b><span>${k}</span></div>`).join('')}</div>`;
  }

  function driverDetailsHTML(p, revealed) {
    if (!revealed) return '<p class="muted" style="font-size:13px;margin-top:10px">Driver details unlock after approval.</p>';
    const rows = [];
    if (has(p.phone)) rows.push(['Phone', U.maskPhone(p.phone)]);
    if (has(p.vehicleNo)) rows.push(['Vehicle no.', p.vehicleNo]);
    if (has(p.vehicleType)) rows.push(['Vehicle type', p.vehicleType]);
    if (has(p.vehicleModel)) rows.push(['Model', p.vehicleModel]);
    if (has(p.mileage)) rows.push(['Mileage', p.mileage + ' km/l']);
    if (has(p.licenseNo)) rows.push(['Licence', p.licenseNo]);
    if (has(p.idProofType) || has(p.idProofNo)) rows.push(['ID proof', [p.idProofType, p.idProofNo].filter(has).join(' · ')]);
    if (has(p.route)) rows.push(['Regular route', p.route]);
    if (!rows.length) return '';
    return `<div style="margin-top:10px">${rows.map(([k, v]) => `<div class="fare-line"><span>${esc(k)}</span><b>${esc(v)}</b></div>`).join('')}</div>
      <div class="admin-docs">${[['Licence', p.licenseUrl], ['ID proof', p.idUrl], ['Vehicle', p.vehicleUrl], ['Photo', p.photoUrl]].map(([l, u]) => u
        ? `<a class="doc-thumb sm" href="${esc(u)}" target="_blank" rel="noopener"><img src="${driveThumb(u)}" alt="${l}" loading="lazy" /><span>${l}</span></a>` : '').join('')}</div>`;
  }

  function tripDetailsHTML(r) {
    const km = safeKm(r.km) || safeKm(r.actualKm) || 0; const rateV = Number(r.agreedRate || r.rate || 0);
    return `<div class="fare-line"><span>From</span><b>${esc(r.from || '—')}</b></div>
      <div class="fare-line"><span>To</span><b>${esc(r.to || '—')}</b></div>
      <div class="fare-line"><span>Distance</span><b>${km.toFixed(1)} km</b></div>
      <div class="fare-line"><span>Passenger</span><b>${esc(r.passengerName || 'Guest')}</b></div>
      <div class="fare-line"><span>Agreed rate</span><b>${U.rate(rateV)}/km</b></div>
      <div class="fare-line"><span>Status</span><b>${esc(r.status || '—')}</b></div>
      <div class="fare-line"><span>Total</span><span class="fare-total">${U.money(km * rateV)}</span></div>`;
  }

  function decisionHTML(id, token) {
    return `<div class="grid" style="grid-template-columns:repeat(3,1fr);gap:8px;margin-top:14px">
      <button class="btn btn-primary" data-act="approve" data-id="${esc(id)}" data-token="${esc(token || '')}">Approve</button>
      <button class="btn btn-ghost" data-act="negotiate" data-id="${esc(id)}">Negotiate</button>
      <button class="btn btn-ghost" data-act="reject" data-id="${esc(id)}" data-token="${esc(token || '')}" style="color:var(--danger)">Reject</button>
    </div>`;
  }
  function negotiateFormHTML(id, rate, token) {
    return `<div class="card" style="margin-top:12px"><div class="field"><label>Your counter price per km (₹)</label>
      <input class="input" id="offerRate" type="number" min="8" max="25" step="0.5" value="${Number(rate || 12).toFixed(1)}" /></div>
      <button class="btn btn-primary btn-block" data-act="send-offer" data-id="${esc(id)}" data-token="${esc(token || '')}">Send counter offer · 60 s timer</button>
      <p class="muted" style="font-size:12px;margin-top:8px">Unlimited rounds. Each offer expires in 60 seconds.</p></div>`;
  }
  function offersHTML(offers) {
    if (!offers || !offers.length) return '';
    return `<h3 class="group-title">Offer history</h3><div class="list">${offers.slice().reverse().map((o) => `
      <div class="row"><div class="ico">💬</div><div><div class="t">${U.rate(o.rate)}/km by ${esc(o.role || o.actor)}</div>
      <div class="s">${U.when(o.createdAt)} · ${esc(statusLabel(o.status))}</div></div>
      <div class="end">${o.status === 'OPEN' ? deadlineHTML(o.expiresAt) : ''}</div></div>`).join('')}</div>`;
  }

  function messagesHTML(msgs, myRole) {
    if (!msgs || !msgs.length) return '<p class="muted" style="font-size:13px">No messages yet. Say hello.</p>';
    const me = myRole || 'passenger';
    return msgs.map((m) => {
      const mine = String(m.by) === me;
      const name = m.name || (m.by === 'driver' ? 'Driver' : m.by === 'passenger' ? 'Passenger' : 'User');
      const who = mine ? 'You' : name;
      const role = m.by ? ` · ${esc(m.by)}` : '';
      return `<div class="msg ${mine ? 'me' : 'them'}">
        <div class="msg-av">${esc(initials(name))}</div>
        <div class="msg-body">
          <div class="msg-who">${esc(who)}${role}</div>
          <div class="bubble ${mine ? 'me' : 'them'}">${esc(m.text)}</div>
          <div class="when">${U.when(m.at)}</div>
        </div></div>`;
    }).join('');
  }

  /* ---------------- Views ---------------- */
  async function activeRequestHTML() {
    const link = localStorage.getItem('mp2.lastRideLink');
    if (!link) return '';
    const lastId = localStorage.getItem('mp2.lastRide');
    let st = 'PENDING', rateV = S.draft.rate, kmV = S.draft.km;
    if (API.configured() && lastId) {
      try { const r = (await API.getRide(lastId)).ride || {}; st = r.status || st; rateV = r.agreedRate || r.rate || rateV; kmV = safeKm(r.km) || kmV; } catch (e) {}
    }
    return `<section class="card active-card" style="margin-top:14px">
      <div class="share-head"><div class="share-av">🛺</div><div style="flex:1;min-width:0"><h2 style="font-size:17px">Your active request</h2>
        <div class="muted">${esc(st)} · ${U.rate(rateV)}/km${kmV ? ' · ' + Number(kmV).toFixed(1) + ' km' : ''}</div></div>
        <span class="pill ${st === 'PENDING' ? 'warn' : ''}">${esc(st)}</span></div>
      <div class="grid" style="grid-template-columns:1fr 1fr;gap:8px;margin-top:10px">
        <a class="btn btn-primary" href="${esc(link)}">Open & chat</a>
        <button class="btn btn-ghost" data-act="copy-link" data-link="${esc(link)}">Copy link</button>
      </div></section>`;
  }

  async function renderHome() {
    let rides = [];
    if (API.configured()) { try { rides = await API.listRides(); } catch (e) { rides = []; } }
    const spent = rides.reduce((a, r) => a + Number(r.finalFare || r.fare || 0), 0);
    const km = rides.reduce((a, r) => a + Number(r.actualKm || r.km || 0), 0);
    const active = rides.filter((r) => ['PENDING', 'AGREED', 'IN_PROGRESS'].indexOf(r.status) !== -1);
    return `${setupBanner()}      <div class="page-head"><div><h1>${S.user ? 'Hi, ' + esc((S.user.name || '').split(' ')[0]) : 'Welcome to MetrePi'} 👋</h1><p>Agree a fair per-km fare. No commission.</p></div><a class="btn btn-primary" href="#/map">+ Request a ride</a></div>
      <section class="hero parallax-bg"><img class="hero-logo" src="metrepi-logo.png" alt="" /><h1>Your ride, your rate</h1><p>Share a QR with a driver, or scan theirs. Negotiate openly and pay directly.</p>
        <div class="cta"><a class="btn btn-primary" href="#/map">Request ride</a><a class="btn btn-ghost" href="#/scan">Scan QR</a></div><span class="deco">🛺</span></section>
      <div class="quick-actions">
        <a class="quick" href="#/map"><span class="q-ico"><i data-lucide="map-pin"></i></span><b>Request</b><small>Set drop & rate</small></a>
        <a class="quick" href="#/scan"><span class="q-ico"><i data-lucide="scan-line"></i></span><b>Scan QR</b><small>Join or view</small></a>
        <a class="quick" href="#/requests"><span class="q-ico"><i data-lucide="list-checks"></i></span><b>Requests</b><small>Negotiate</small></a>
        <a class="quick" href="#/ride"><span class="q-ico"><i data-lucide="car-taxi-front"></i></span><b>Live ride</b><small>Track & pay</small></a>
      </div>
      <section class="card rate-adjust" style="margin-top:14px"><h3>Your price per km</h3>
        <div class="adj" style="justify-content:center;margin-top:8px">
          <button class="adj-btn" data-act="home-rate-down">−</button>
          <input class="input rate-input" id="homeRateInput" type="number" inputmode="decimal" min="8" max="25" step="0.5" value="${Number(S.draft.rate || 12).toFixed(1)}" aria-label="Price per km" />
          <button class="adj-btn" data-act="home-rate-up">+</button>
        </div>
        <p class="muted" style="font-size:12px;text-align:center;margin-top:8px">Band ₹8 – ₹25. Editable on the opening page; locked after agreement.</p></section>
      <div class="stats" style="margin-top:14px">
        <div class="card stat"><div class="k">Rides</div><div class="v">${rides.length}</div><div class="d">all time</div></div>
        <div class="card stat"><div class="k">Spent</div><div class="v">${U.money(spent)}</div><div class="d">direct to driver</div></div>
        <div class="card stat"><div class="k">Distance</div><div class="v">${km.toFixed(1)}<small style="font-size:13px"> km</small></div><div class="d">travelled</div></div>
        <div class="card stat"><div class="k">Status</div><div class="v" style="font-size:18px">${S.user ? esc(S.user.role) : 'Guest'}</div><div class="d">${S.user ? esc(S.user.status) : 'QR works without login'}</div></div>
      </div>
      ${await activeRequestHTML()}
`;
  }

  function savedPlaces() { try { return JSON.parse(localStorage.getItem('mp2.savedPlaces') || '[]'); } catch (e) { return []; } }
  function savedPlacesHTML() { return savedPlaces().map((p, i) => `<option value="${i}">${esc(p.name || '').slice(0, 40)}</option>`).join(''); }
  function savePlace(pt) { const list = savedPlaces().filter((p) => p.name !== pt.name); list.unshift(pt); localStorage.setItem('mp2.savedPlaces', JSON.stringify(list.slice(0, 12))); }
  async function renderMap() {
    const d = S.draft;
    return `${setupBanner()}
      <div class="page-head"><div><h1>Map & request</h1><p>Enter From & To, search once, then adjust pickup/drop.</p></div><span class="pill">Searchable map</span></div>
      <div class="map-grid"><div>
        <div class="map-wrap">
          <div class="map" id="map"></div>
          <div class="map-search" style="flex-direction:column">
            <input class="input" id="fromSearch" placeholder="From…" value="${d.pick ? esc(d.pick.name) : ''}" aria-label="From" />
            <input class="input" id="toSearch" placeholder="To…" value="${d.drop ? esc(d.drop.name) : ''}" aria-label="To" />
            <button class="btn btn-ghost btn-sm" data-act="swap-points">⇅ Swap pickup and drop</button>
          </div>
        </div>
        <div class="grid" style="grid-template-columns:repeat(3,1fr);gap:8px;margin-top:8px">
          <button class="btn btn-ghost" data-act="recenter">Recenter</button>
          <button class="btn btn-ghost" data-act="target" data-target="pick">Select pickup</button>
          <button class="btn btn-ghost" data-act="target" data-target="drop">Select drop</button>
        </div>
        <p class="muted" style="font-size:12px;margin-top:8px">Long-press the map, then choose pickup or drop.</p>
        <div class="grid" style="grid-template-columns:1fr 1fr;gap:8px;margin-top:8px">
          <button class="btn btn-ghost" data-act="locate-me">Use my location</button>
          <button class="btn btn-ghost" data-act="clear-points">Clear points</button>
        </div>
      </div>
      <aside class="sheet" id="sheet">
        <h3 style="margin-bottom:8px">Your trip</h3>
        <div class="fare-line"><span>Pickup</span><b id="pickLabel">${d.pick ? esc(d.pick.name) : 'Not set'}</b></div>
        <div class="fare-line"><span>Drop</span><b id="dropLabel">${d.drop ? esc(d.drop.name) : 'Not set'}</b></div>
        <div class="fare-line"><span>Road distance</span><b id="distLabel">${d.km ? Number(d.km).toFixed(1) + ' km' : '—'}</b></div>
        <button class="btn btn-ghost btn-block" data-act="calculate-fare" style="margin-top:8px">Calculate fair price</button>
        <div class="negotiate"><div class="negotiate-head"><span>Price per km</span><span class="muted">₹8 – ₹25</span></div>
          <div class="adj">
            <button class="adj-btn" data-act="rate-down" aria-label="Decrease">−</button>
            <input class="input rate-input" id="rateInput" type="number" inputmode="decimal" min="8" max="25" step="0.5" value="${Number(d.rate || 12).toFixed(1)}" aria-label="Price per km" />
            <button class="adj-btn" data-act="rate-up" aria-label="Increase">+</button>
          </div>
          <b id="rateLabel" class="muted" style="font-size:12px">₹/km</b>
        </div>
        <div id="meterSlot" class="meter-slot">${meterHTML(d.km || 0, d.rate)}</div>
        <div class="seg mode-seg" style="margin-top:12px">${[['Auto','car-taxi-front'],['Shared','users'],['Cab','car'],['Truck','truck'],['Two wheeler','bike']].map(([m, ic]) => `<button data-act="mode" data-mode="${m}" class="${m === d.mode ? 'on' : ''}"><i data-lucide="${ic}"></i>${m}</button>`).join('')}</div>
        <button class="btn btn-primary btn-block" data-act="create-ride" style="margin-top:14px">Create ride request & QR</button>
        <p class="muted" style="font-size:12px;margin-top:8px;text-align:center">Passengers can share a QR without registering. Drivers must register and be approved.</p>
        <div id="createdSlot"></div>
      </aside></div>`;
  }

  async function renderScan() {
    return `${setupBanner()}
      <div class="page-head"><div><h1>Scan QR</h1><p>Scan a passenger request or an approved driver profile.</p></div><span class="pill">Live camera</span></div>
      <div class="two"><section class="card">
        <div class="scanner" id="scanner"><div class="frame"><div class="laser"></div></div><div class="scanner-cap">Point at a MetrePi QR code</div></div>
        <div class="grid" style="grid-template-columns:1fr 1fr;margin-top:14px"><button class="btn btn-primary" data-act="start-scan">Start camera</button><button class="btn btn-ghost" data-act="stop-scan">Stop</button></div>
      </section><section class="card"><h3 style="margin-bottom:10px">Or paste a shared link</h3>
        <div class="field"><label>MetrePi link</label><input class="input" id="linkInput" placeholder="#/invite?d=..." /></div>
        <button class="btn btn-primary btn-block" data-act="open-link">Open link</button>
        <p class="muted" style="font-size:13px;margin-top:12px">The QR carries all ride details in the URL, so it works even offline. When a backend is connected, details are verified against your Sheet.</p>
      </section></div>`;
  }

  async function renderRequests() {
    let rides = [];
    if (API.configured()) { try { rides = await API.listRides(); } catch (e) { return `${setupBanner()}<p class="muted">${esc(e.message)}</p>`; } }
    let offers = [];
    if (S.negotiateRide && API.configured()) { try { const o = await API.getRideOffers(S.negotiateRide); offers = Array.isArray(o) ? o : (o.offers || []); } catch (e) {} }
    return `${setupBanner()}
      <div class="page-head"><div><h1>Requests</h1><p>Ride requests, negotiation and decisions.</p></div><a class="btn btn-primary" href="#/map">+ New request</a></div>
      <section class="card"><div class="list">${rides.length ? rides.map((r) => {
        const mine = !!(S.user && (r.passengerPhone === S.user.phone || r.driverId));
        const open = r.status === 'PENDING' || r.status === 'AGREED' || r.status === 'IN_PROGRESS';
        return `<div class="row"><div class="ico">🛺</div><div><div class="t">${esc(r.from)} → ${esc(r.to)}</div>
          <div class="s">${U.when(r.createdAt)} · ${(safeKm(r.km) || 0).toFixed(1)} km · ${U.rate(r.agreedRate || r.rate)}/km · ${esc(statusLabel(r.status))}</div></div>
          <div class="end">${U.money(r.finalFare || r.fare)}${r.status === 'PENDING' ? `<div class="s">${deadlineHTML(r.expiresAt)}</div>` : ''}</div></div>
          ${open ? `<div class="grid" style="grid-template-columns:repeat(3,1fr);gap:8px;padding:0 12px 12px">
            <button class="btn btn-primary btn-sm" data-act="view-request" data-id="${esc(r.id)}">Open</button>
            <button class="btn btn-ghost btn-sm" data-act="negotiate" data-id="${esc(r.id)}">Negotiate</button>
            <button class="btn btn-ghost btn-sm" data-act="reject" data-id="${esc(r.id)}">Reject</button></div>` : ''}
          ${r.status === 'AGREED' ? `<div style="padding:0 12px 12px"><button class="btn btn-primary btn-block btn-sm" data-act="start-trip" data-id="${esc(r.id)}">Start trip</button>
            ${S.otpFor === r.id ? `<div style="margin-top:8px"><input class="input" id="startOtp" inputmode="numeric" maxlength="6" placeholder="Enter 6-digit OTP from passenger" /><button class="btn btn-primary btn-block btn-sm" data-act="start-trip-confirm" data-id="${esc(r.id)}" style="margin-top:8px">Confirm & start</button></div>` : ''}</div>` : ''}
          ${r.status === 'IN_PROGRESS' ? `<div style="padding:0 12px 12px"><div class="grid" style="grid-template-columns:1fr 1fr;gap:8px"><button class="btn btn-primary btn-sm" data-act="open-trip" data-id="${esc(r.id)}">Live tracking</button><button class="btn btn-ghost btn-sm" data-act="end-trip" data-id="${esc(r.id)}">End trip</button></div></div>` : ''}
          ${r.status === 'COMPLETED' ? `<div style="padding:0 12px 12px"><div class="grid" style="grid-template-columns:1fr 1fr;gap:8px">
            <button class="btn btn-ghost btn-sm" data-act="pay-upi" data-id="${esc(r.id)}">Pay UPI</button>
            <button class="btn btn-ghost btn-sm" data-act="track" data-id="${esc(r.id)}">Trip receipt</button></div>
            <div class="stars-row" aria-label="Rate driver">${[1,2,3,4,5].map((n) => `<button class="star" data-act="rate-trip" data-id="${esc(r.id)}" data-stars="${n}" aria-label="${n} stars">★</button>`).join('')}</div></div>` : ''}
          ${S.negotiateRide === r.id ? negotiateFormHTML(r.id, r.rate) : ''}
        </div>`;
      }).join('') : '<p class="muted">No requests yet.</p>'}</div></section>
      ${offers.length ? offersHTML(offers) : ''}`;
  }

  async function renderInvite(q) {
    let p = U.unpack(U.unb64url(q.get('d') || '')) || {};
    const rideId = p.rideId || p.id || '';
    let offers = [], msgs = [];
    if (rideId && API.configured()) {
      try { const live = await API.getRide(rideId); p = mergeDefined(p, live.ride || {}); if (live.driver) p.driver = live.driver; } catch (e) {}
      try { const o = await API.getRideOffers(rideId); offers = Array.isArray(o) ? o : (o.offers || []); } catch (e) {}
      try { msgs = await API.listMessages(rideId); } catch (e) {}
    }
    p = sanitizeShare(p);
    const openOffer = offers.slice().reverse().filter((o) => String(o.status) === 'OPEN')[0];
    if (openOffer && safeRate(openOffer.rate)) p.rate = safeRate(openOffer.rate);
    S.qrPayload = p; S.shareRideId = rideId;
    const mine = !!(S.user && p.passengerPhone && String(p.passengerPhone) === String(S.user.phone));
    const status = safeStatus(p.status);
    let otpInfo = null;
    if (['AGREED', 'IN_PROGRESS'].includes(status) && rideId && p.qrToken && API.configured()) {
      try { otpInfo = await API.getStartOtp(rideId, p.qrToken); } catch (e) {}
    }
    return `${setupBanner()}
      <div class="page-head"><div><h1>Ride request</h1><p>${mine ? 'Your request' : 'Shared request · negotiate the fare'}</p></div>
        <span class="pill ${status === 'PENDING' ? 'warn' : ''}" id="rideStatusPill">${esc(statusLabel(status))}</span></div>
      <section class="card share-card">
        ${(() => { const idx = status === 'COMPLETED' ? 4 : status === 'IN_PROGRESS' ? 3 : status === 'AGREED' ? 2 : (offers.length || p.driver) ? 1 : 0; return `<div class="steps">${['Request', 'Driver', 'Agreed', 'Trip', 'Done'].map((x, i) => `<span class="${i < idx ? 'done' : i === idx ? 'on' : ''}">${x}</span>`).join('')}</div>`; })()}
        ${shareHeaderHTML(p, 'request')}
        ${routeCardHTML(p)}
        ${statsChipsHTML(p)}
        ${safeKm(p.km) && (safeRate(p.rate) || safeRate(p.agreedRate)) ? `<div class="fare-line"><span>${Number(p.km).toFixed(1)} km × ${U.rate(safeRate(p.agreedRate) || safeRate(p.rate))}/km</span><b>${U.money(Number(p.km) * Number(safeRate(p.agreedRate) || safeRate(p.rate)))}</b></div>` : ''}
        ${p.expiresAt ? `<div class="countdown">Expires in ${deadlineHTML(p.expiresAt)}</div>` : ''}
        <div id="agreedBanner" class="agreed-banner" ${['AGREED','IN_PROGRESS','COMPLETED'].includes(status) ? '' : 'hidden'}>${['AGREED','IN_PROGRESS','COMPLETED'].includes(status) ? `Rate agreed: <b>${U.rate(p.agreedRate || p.rate)}/km</b> · ${esc(statusLabel(status))}` : ''}</div>
        <div id="latestOffer" class="countdown">${openOffer ? `Latest counter: <b>${U.rate(openOffer.rate)}/km</b> by ${esc(openOffer.role || openOffer.actor || 'user')}` : ''}</div>
        <div class="fare-line"><span>Passenger</span><b>${esc(p.passengerName || 'Guest')}${has(p.passengerPhone) ? ' · ' + esc(U.maskPhone(p.passengerPhone)) : ''}</b></div>
        ${has(p.driverName) || p.driver ? `<div class="fare-line"><span>Driver</span><b>${esc(p.driverName || (p.driver && p.driver.name) || 'Assigned')}</b></div>` : ''}
        ${rideId && (S.user || p.qrToken) ? `<div class="grid" style="grid-template-columns:1fr 1fr;gap:8px;margin-top:12px">
          <button class="btn btn-primary" data-act="approve" data-id="${esc(rideId)}" data-token="${esc(p.qrToken || '')}" ${status !== 'PENDING' ? 'disabled' : ''}>Approve ₹${Number(safeRate(p.agreedRate) || safeRate(p.rate) || 0).toFixed(1)}</button>
          <button class="btn btn-ghost" data-act="reject" data-id="${esc(rideId)}" data-token="${esc(p.qrToken || '')}" ${status !== 'PENDING' ? 'disabled' : ''} style="color:var(--danger)">Reject</button>
        </div>
        <div class="card" style="margin-top:12px"><div class="field" style="margin-bottom:8px"><label>Your price per km (editable)</label>
          <input class="input" id="offerRate" type="number" min="8" max="25" step="0.5" value="${Number(safeRate(p.rate) || 12).toFixed(1)}" /></div>
          <button class="btn btn-primary btn-block" data-act="send-offer" data-id="${esc(rideId)}" data-token="${esc(p.qrToken || '')}">Send counter offer</button>
        </div>` : `<a class="btn btn-primary btn-block" href="#/auth" style="margin-top:14px">Login to respond</a>`}
        ${status === 'AGREED' ? (isDriver()
          ? `<div class="card otp-card"><h3>Enter start OTP</h3><p class="muted" style="font-size:13px">Ask the passenger for the 6-digit code on their screen.</p>
             <input class="input otp-input" id="startOtp" inputmode="numeric" maxlength="6" placeholder="6-digit OTP" />
             <button class="btn btn-primary btn-block" data-act="start-with-otp" data-id="${esc(rideId)}">Start ride</button></div>`
          : `<div class="card otp-card"><div class="muted" style="font-size:13px">Show this to your driver to start the ride</div>
             <div class="start-otp">${esc((otpInfo && otpInfo.otp) || '------')}</div>
             <div class="muted" style="font-size:12px">Expires in ${otpInfo && otpInfo.expiresAt ? deadlineHTML(otpInfo.expiresAt) : '10:00'}</div></div>`) : ''}
        ${status === 'IN_PROGRESS' ? '<a class="btn btn-primary btn-block" href="#/ride" style="margin-top:12px">Open live ride</a>' : ''}
        ${rideId ? `<div id="liveThread" class="live-thread">${offersHTML(offers)}</div>
          <div class="chat-panel">
            <h3 class="group-title" style="margin:14px 0 8px">Chat</h3>
            <div class="chat" id="chatLog">${messagesHTML(msgs, isDriver() ? 'driver' : 'passenger')}</div>
            <div class="chat-input">
              <input class="input" id="chatMsg" placeholder="Message the other side…" maxlength="500" aria-label="Message" />
              <button class="btn btn-primary btn-sm" data-act="send-chat" data-id="${esc(rideId)}">Send</button>
            </div>
          </div>` : ''}
      </section>`;
  }

  async function renderDriver(q) {
    let p = U.unpack(U.unb64url(q.get('d') || '')) || {};
    if (p.driverId && API.configured()) { try { p = mergeDefined(p, await API.getPublicDriver(p.driverId)); } catch (e) {} }
    p = sanitizeShare(p);
    S.qrPayload = p;
    const revealed = !!p.approved || p.status === 'APPROVED';
    return `${setupBanner()}
      <div class="page-head"><div><h1>Driver profile</h1><p>Shared by QR. Details unlock after approval.</p></div>
        <span class="pill ${revealed ? '' : 'warn'}">${revealed ? 'Approved' : 'Not approved yet'}</span></div>
      <section class="card share-card">
        ${shareHeaderHTML(p, 'driver')}
        <div class="plate-chip" style="display:block;text-align:center">${esc(p.vehicleNo || 'NO PLATE')}</div>
        ${driverDetailsHTML(p, revealed)}
        ${statsChipsHTML(p)}
        <p class="muted" style="font-size:13px;margin-top:10px">Fare is distance × agreed rate. Pay directly: cash or UPI.</p>
        ${decisionHTML(p.id || p.rideId || p.driverId)}
        ${S.negotiateRide === (p.id || p.rideId) ? negotiateFormHTML(p.id || p.rideId, p.rate, p.qrToken) : ''}
      </section>`;
  }

  async function renderRide() {
    const id = S.activeRide || localStorage.getItem('mp2.activeRide') || '';
    if (!id) return `${setupBanner()}<section class="card" style="text-align:center;padding:30px"><div style="font-size:48px">🛺</div><h3>No active ride</h3><p class="muted">Create and agree a ride first.</p><a class="btn btn-primary" href="#/map">Go to map</a></section>`;
    let r = {}; let drvInfo = {};
    try { const info = await API.getRide(id); r = info.ride || {}; drvInfo = info.driver || {}; } catch (e) { return `<p class="muted">${esc(e.message)}</p>`; }
    S.liveRide = r;
    const secs = r.startAt ? Math.floor((Date.now() - Number(r.startAt)) / 1000) : 0;
    const km = Number(r.actualKm || r.km || 0);
    return `${setupBanner()}
      <div class="page-head"><div><h1>Live ride</h1><p>${esc(r.from)} → ${esc(r.to)}</p></div><span class="chip chip-live"><i></i> Live GPS</span></div>
      <div class="dash-grid"><div class="grid">
        <section class="card trip-hero"><div class="t">Elapsed time</div><div class="big-timer" id="liveClock">${U.fmtTime(secs)}</div>
          <div class="metrics"><div><b id="liveKm">${km.toFixed(2)} km</b><span>Distance</span></div><div><b>${U.rate(r.agreedRate || r.rate)}</b><span>Per km</span></div><div><b>${U.money(km * Number(r.agreedRate || r.rate || 0))}</b><span>Fare</span></div></div>${isDriver() ? `<div class='metric-chip'>Mileage ${esc(drvInfo.mileage || '—')} km/l · trip ${km.toFixed(1)} km</div>` : ''}
          <div class="grid" style="grid-template-columns:1fr 1fr;gap:8px"><button class="btn btn-ghost" data-act="sos">🆘 SOS</button><button class="btn btn-primary" data-act="end-trip" data-id="${esc(r.id)}">✓ End trip</button></div>
        </section>
        <section class="card"><h3 style="margin-bottom:8px">Live vehicle location</h3><div class="map" id="liveMap" style="height:320px"></div>
          <p class="muted" style="font-size:12px;margin-top:8px">Driver GPS pings are stored in the Sheet; passengers poll the latest position.</p></section>
      </div><div class="grid"><section class="card"><h3 style="margin-bottom:8px">Trip details</h3>
        ${tripDetailsHTML(r)}</section></div></div>`;
  }

  async function renderAuth() {
    const u = S.user;
    const LOGO = '<img class="auth-logo" src="metrepi-logo.png" alt="MetrePi logo" />';
    if (u) {
      let drv = null;
      if (API.configured()) { try { drv = (await API.me()).driver; } catch (e) {} }
      return `${setupBanner()}
        <div class="two"><div>
          <section class="card glass auth-card">${LOGO}<h3>Signed in</h3>
            <div class="fare-line"><span>Email</span><b>${esc(u.email || '—')}</b></div><div class="fare-line"><span>Phone</span><b>${esc(u.phone || '—')}</b></div><div class="fare-line"><span>Role</span><b>${esc(u.role === 'driver' ? 'Driver' : u.role === 'admin' ? 'Admin' : 'Passenger')}</b></div><div class="fare-line"><span>Status</span><b>${esc(statusLabel(u.status))}</b></div>
            <button class="btn btn-ghost btn-block" data-act="logout" style="margin-top:12px">Sign out</button></section>
          <section class="card glass" style="margin-top:14px"><h3>Simple user profile</h3>
            <div class="field"><label>Name</label><input class="input" id="userName" value="${esc(u.name)}" /></div>
            <div class="field"><label>UPI ID (optional)</label><input class="input" id="userUpi" value="${esc(u.upiId || '')}" /></div>
            <button class="btn btn-primary btn-block" data-act="save-user">Save profile</button></section>
        </div><div>
          <section class="card glass" style="margin-top:14px"><h3>Driver registration</h3>${driverKycHTML(u, drv)}</section>
        </div></div>`;
    }
    return `${setupBanner()}
      <section class="card glass auth-card auth-simple">
        ${LOGO}
        <div class="auth-title-row"><h1>Login Account</h1><i data-lucide="circle-user"></i></div>
        <p class="muted">Hello, welcome back to our account!</p>
        <div class="seg auth-tabs" id="loginTabs"><button class="on" data-login-mode="email">Email</button><button data-login-mode="phone">Phone Number</button></div>
        <div class="seg auth-tabs" id="loginRole"><button class="on" data-login-role="user">Login as User</button><button data-login-role="driver">Login as Driver</button></div>
        <div class="field"><label id="loginLabel">Email Address</label><input class="input" id="loginNumber" placeholder="Enter Email Address" /></div>
        <div class="field"><label>PIN</label><input class="input" id="loginPin" type="password" inputmode="numeric" maxlength="4" placeholder="Enter PIN" /></div>
        <a class="forgot" href="#/verify">Forgot PIN?</a>
        <button class="btn btn-primary btn-block auth-btn" data-act="login-pin">LOGIN</button>
        <div class="divider">Or login with</div>
        <button class="btn btn-ghost btn-block" data-act="nav" data-to="#/verify"><i data-lucide="mail"></i> Login with OTP</button>
        <div class="divider thin"></div>
        <div class="auth-switch center"><span>Not registered yet?</span><a class="link" href="#/register">Create Account</a></div>
      </section>`;
  }


  const SUBMIT_LABELS = {
    'login-pin': 'Signing in…', 'login-otp-start': 'Sending OTP…', 'login-otp-verify': 'Verifying…',
    'send-signup-otp': 'Sending OTP…', 'signup': 'Creating account…', 'save-user': 'Saving…',
    'admin-decision': 'Saving…', 'admin-notify': 'Sending notice…', 'create-ride': 'Creating request…',
    'test-backend': 'Testing…', 'send-verify-otp': 'Sending OTP…', 'verify-login': 'Verifying…',
    'send-chat': 'Sending…', 'save-appurl': 'Saving…', 'approve': 'Approving…', 'reject': 'Rejecting…',
    'send-offer': 'Sending counter…'
  };
  let busyTimer = null;
  function beginBusy(btn, label) {
    if (!btn || btn.dataset.busy) return;
    btn.dataset.busy = '1';
    if (!btn.dataset.original) btn.dataset.original = btn.textContent.trim();
    let pct = 12;
    setBtnProgress(btn, label || 'Working…', pct);
    clearInterval(busyTimer);
    busyTimer = setInterval(() => { pct = Math.min(88, pct + 9); setBtnProgress(btn, label || 'Working…', pct); }, 380);
  }
  function endBusy(btn) {
    if (!btn) return;
    clearInterval(busyTimer); busyTimer = null;
    btn.dataset.busy = '';
    btn.disabled = false;
    btn.classList.remove('btn-loading');
    btn.style.removeProperty('--p');
    if (btn.dataset.original) btn.textContent = btn.dataset.original;
  }
  function setBtnProgress(btn, label, pct) {
    if (!btn) return;
    btn.disabled = true;
    btn.classList.add('btn-loading');
    btn.style.setProperty('--p', Math.max(0, Math.min(100, pct)) + '%');
    btn.innerHTML = `<span class="spinner" aria-hidden="true"></span><span class="btn-loading-label">${esc(label)}</span>`;
  }
  function fileField(id, label, accept) {
    return `<div class="file-field">
      <div class="file-label">${label}</div>
      <div class="file-box">
        <div class="file-status" id="${id}Status"><span class="muted">No file added</span></div>
        <button class="btn btn-ghost btn-sm" data-act="pick-file" data-for="${id}">Add</button>
      </div>
      <input type="file" id="${id}" accept="${accept}" data-file-input hidden />
    </div>`;
  }
  function driverKycHTML(u, drv) {
    if (drv && drv.status === 'APPROVED') return `<div class="hero" style="padding:14px">Approved driver · ${esc(drv.vehicleNo)}</div>`;
    return `<p class="muted" style="font-size:13px;margin-bottom:12px">Requires name, vehicle, licence and ID proof. Photos go to Google Drive. Admin approval needed.</p>
      <div class="group-title" style="margin-top:0">Personal</div>
      <div class="field"><label>Full name</label><input class="input" id="drvName" value="${esc(u.name)}" /></div>
      <div class="group-title">Vehicle</div>
      <div class="field"><label>Vehicle number</label><input class="input" id="drvVehicleNo" placeholder="AP 07 AX 4821" /></div>
      <div class="grid" style="grid-template-columns:1fr 1fr;gap:8px">
        <div class="field"><label>Vehicle model</label><input class="input" id="drvModel" placeholder="Bajaj RE" /></div>
        <div class="field"><label>Vehicle type</label><select class="input" id="drvType"><option>Auto</option><option>Shared</option><option>Cab</option><option>Truck</option><option>Two wheeler</option></select></div>
      </div>
      <div class="field"><label>Vehicle mileage (km/l)</label><input class="input" id="drvMileage" type="number" placeholder="40" /></div>
      <div class="field"><label>License number</label><input class="input" id="drvLicense" /></div>
      <div class="grid" style="grid-template-columns:1fr 1fr;gap:8px">
        <div class="field"><label>ID proof type</label><select class="input" id="drvIdType"><option>Aadhaar</option><option>Voter ID</option><option>Passport</option></select></div>
        <div class="field"><label>ID proof number</label><input class="input" id="drvIdNo" /></div>
      </div>
      <div class="field"><label>Regular route (optional)</label><input class="input" id="drvRoute" placeholder="Kothapet → AU College" /></div>
      <div class="field"><label>Preferred ₹/km</label><input class="input" id="drvRate" type="number" value="12" step="0.5" /></div>
      <div class="group-title">Documents</div>
      <div class="file-grid">
        ${fileField('fPhoto', 'Photo', 'image/*')}
        ${fileField('fLicense', 'License scan', 'image/*,application/pdf')}
        ${fileField('fId', 'ID proof scan', 'image/*,application/pdf')}
        ${fileField('fVehicle', 'Vehicle photo', 'image/*')}
      </div>
      <button class="btn btn-primary btn-block" data-act="register-driver">Submit for approval</button>
      ${drv && drv.status === 'PENDING' ? '<p class="pill warn" style="margin-top:10px;display:inline-block">Pending admin approval</p>' : ''}`;
  }

  async function renderRegister() {
    const LOGO = '<img class="auth-logo" src="metrepi-logo.png" alt="MetrePi logo" />';
    return `${setupBanner()}
      <section class="card glass auth-card auth-simple">
        ${LOGO}
        <h1>Create Account</h1><p class="muted">Join the MetrePi family today!</p>
        <div class="seg auth-tabs" id="signupRole"><button class="on" data-signup-role="user">User</button><button data-signup-role="driver">Driver</button><button data-signup-role="both">Both</button></div>
        <div class="field"><label>Full Name</label><input class="input" id="regName" placeholder="Enter Full Name" /></div>
        <div class="field"><label>Email Address</label><input class="input" id="regEmail" type="email" placeholder="Enter Email Address" /></div>
        <div class="field"><label>Phone number <span class="muted">(optional)</span></label><div class="phone-wrap"><select class="country"><option>🇮🇳 +91</option><option>+1</option><option>+44</option></select><input class="input" id="regPhone" inputmode="numeric" placeholder="Phone number" /></div></div>
        <div class="grid" style="grid-template-columns:1fr 1fr;gap:8px">
          <div class="field"><label>Create PIN</label><input class="input" id="regPin" type="password" inputmode="numeric" maxlength="4" placeholder="Create PIN" /></div>
          <div class="field"><label>Confirm PIN</label><input class="input" id="regPin2" type="password" inputmode="numeric" maxlength="4" placeholder="Confirm PIN" /></div>
        </div>
        <button class="btn btn-ghost btn-block" data-act="send-signup-otp">SEND OTP</button>
        <label style="margin-top:14px;font-size:12px;color:var(--muted);text-transform:uppercase">Enter Email Verification OTP</label>
        ${otpBoxes('regOtp')}
        <div class="otp-resend" id="regOtpResendRow" hidden>Resend OTP in <span id="regOtpResend" data-deadline="">01:59</span></div>
        <button class="btn btn-primary btn-block auth-btn" data-act="signup">REGISTER</button>
        <div class="auth-switch center"><span>Already registered?</span><a class="link" href="#/auth">Login</a></div>
      </section>`;
  }

  function startOtpCountdown(id) {
    const el = document.getElementById(id);
    if (el) el.dataset.deadline = String(Date.now() + 119000);
    const row = id === 'regOtpResend' ? document.getElementById('regOtpResendRow') : document.getElementById('verifyOtpResendRow');
    if (row) row.hidden = false;
  }
  function combineOtp(prefix) {
    let out = '';
    for (let i = 0; i < 6; i++) { const el = document.getElementById(prefix + i); if (el) out += el.value; }
    const hidden = document.getElementById(prefix); if (hidden) hidden.value = out;
    return out;
  }
  function otpBoxes(prefix) {
    return `<div class="otp-grid">${[0,1,2,3,4,5].map((i) => `<input class="otp-box" id="${prefix}${i}" inputmode="numeric" maxlength="1" aria-label="OTP digit ${i + 1}" />`).join('')}</div><input type="hidden" id="${prefix}" />`;
  }

  async function renderVerify() {
    const LOGO = '<img class="auth-logo" src="metrepi-logo.png" alt="MetrePi logo" />';
    return `${setupBanner()}
      <section class="card glass auth-card auth-simple">
        ${LOGO}
        <h1>Verify Your Account</h1><p class="muted">We'll send you a secure OTP.</p>
        <div class="seg auth-tabs" id="verifyTabs"><button class="on" data-verify-mode="email">Email</button><button data-verify-mode="phone">Phone Number</button></div>
        <div class="field"><label>Registered Email / Number</label><div class="phone-wrap"><select class="country"><option>🇮🇳 +91</option><option>+1</option><option>+44</option></select><input class="input" id="verifyTarget" placeholder="Enter Registered Email / Number" /></div></div>
        <button class="btn btn-ghost btn-block" data-act="send-verify-otp">SEND OTP</button>
        <label style="margin-top:14px;font-size:12px;color:var(--muted);text-transform:uppercase">Enter Verification OTP</label>
        ${otpBoxes('verifyOtp')}
        <div class="otp-resend" id="verifyOtpResendRow" hidden>Resend OTP in <span id="verifyOtpResend" data-deadline="">01:59</span></div>
        <button class="btn btn-primary btn-block auth-btn" data-act="verify-login">VERIFY & LOGIN</button>
        <div class="auth-switch center"><a class="link" href="#/auth">Back to Login</a></div>
      </section>`;
  }

  async function renderWelcome() {
    const name = (S.user && S.user.name) || 'Friend';
    return `<section class="card glass auth-card welcome-card">
      <img class="welcome-logo" src="metrepi-logo.png" alt="MetrePi" />
      <h1>WELCOME ABOARD!</h1><h2>Hello, ${esc(name)}!</h2>
      <p>Welcome to the MetrePi Family!</p>
      <p class="muted">Your account is successfully registered. We're happy to have you as part of our journey, let's transform city commission-less.</p>
      <p>Let's make every ride fair, transparent and trustworthy.</p>
      <div class="divider thin"></div>
      <h3>Happy & Safe Journeys!</h3><p>Warm Wishes, Team MetrePi</p>
      <blockquote>One commitment for your ride. Let's put on meter for every ride.</blockquote>
      <a class="btn btn-primary btn-block" href="#/home"><img class="footer-logo" src="metrepi-logo.png" alt="" /> MetrePi</a>
    </section>`;
  }

  async function renderAdmin() {
    if (!isAdmin()) return `${setupBanner()}<section class="card"><h3>Admin only</h3><p class="muted">Login with the admin phone (set in code.gs).</p><a class="btn btn-primary" href="#/auth">Go to login</a></section>`;
    let drivers = [], stats = {}, rides = [];
    try { drivers = await API.adminListDrivers(); stats = await API.adminStats(); } catch (e) { return `<p class="muted">${esc(e.message)}</p>`; }
    try { rides = await API.listRides(); } catch (e) { rides = []; }
    return `${setupBanner()}
      <div class="page-head"><div><h1>Admin</h1><p>Approve drivers, view ride requests, send notifications.</p></div></div>
      <section class="card" style="margin-bottom:14px"><h3 style="margin-bottom:8px">Admin notifications</h3>
        <div class="field"><label>Message</label><input class="input" id="adminNotifyMsg" placeholder="Notification to users/drivers" /></div>
        <div class="grid" style="grid-template-columns:repeat(3,1fr);gap:8px">
          <button class="btn btn-ghost btn-sm" data-act="admin-notify" data-target="all">All</button>
          <button class="btn btn-ghost btn-sm" data-act="admin-notify" data-target="users">Users</button>
          <button class="btn btn-ghost btn-sm" data-act="admin-notify" data-target="drivers">Drivers</button>
        </div></section>
      <section class="card" style="margin-bottom:14px"><h3 style="margin-bottom:8px">Ride requests</h3><div class="list">
        ${rides.length ? rides.slice(0,30).map((r)=>`<div class="row"><div class="ico">🛺</div><div style="flex:1"><div class="t">${esc(r.from)} → ${esc(r.to)}</div><div class="s">${Number(r.km||0).toFixed(1)} km · ${U.rate(r.agreedRate||r.rate)}/km · ${esc(statusLabel(r.status))}</div></div><div class="end">${U.money(r.finalFare||r.fare)}<div style="margin-top:6px"><button class="btn btn-ghost btn-sm" data-act="view-request" data-id="${esc(r.id)}">View</button><button class="btn btn-primary btn-sm" data-act="admin-approve-ride" data-id="${esc(r.id)}">Approve</button></div></div></div>`).join('') : '<p class="muted">No ride requests.</p>'}
      </div></section>
      <div class="stats" style="margin-bottom:14px">
        <div class="card stat"><div class="k">Drivers</div><div class="v">${stats.drivers || 0}</div></div>
        <div class="card stat"><div class="k">Pending</div><div class="v">${stats.pending || 0}</div></div>
        <div class="card stat"><div class="k">Approved</div><div class="v">${stats.approved || 0}</div></div>
        <div class="card stat"><div class="k">Rides</div><div class="v">${stats.rides || 0}</div></div>
      </div>
      <section class="card"><h3 style="margin-bottom:10px">Driver approvals</h3><div class="list">
        ${drivers.length ? drivers.map((d) => `<div class="row"><div class="ico">🧔</div><div style="flex:1">
          <div class="t">${esc(d.name)} · ${esc(d.vehicleNo || 'no vehicle')}</div>
          <div class="s">${esc(d.phone)} · ${esc(d.licenseNo)} · ${esc(statusLabel(d.status))}</div>
          <div class="admin-docs">
            ${[['License', d.licenseUrl], ['ID proof', d.idUrl], ['Vehicle', d.vehicleUrl], ['Photo', d.photoUrl]].map(([label, url]) => url
              ? `<a class="doc-thumb sm" href="${esc(url)}" target="_blank" rel="noopener"><img src="${driveThumb(url)}" alt="${label}" loading="lazy" /><span>${label}</span></a>`
              : `<span class="doc-thumb sm empty"><span class="muted">No ${label.toLowerCase()}</span></span>`).join('')}
          </div>
        </div><div class="grid" style="gap:6px"><button class="btn btn-primary btn-sm" data-act="admin-decision" data-id="${esc(d.id)}" data-yes="1">Approve</button><button class="btn btn-ghost btn-sm" data-act="admin-decision" data-id="${esc(d.id)}" data-yes="0">Reject</button></div></div>`).join('') : '<p class="muted">No driver applications yet.</p>'}
      </div></section>`;
  }

  async function renderProfile() {
    const u = S.user;
    let drv = null;
    if (u && API.configured()) { try { drv = (await API.me()).driver; } catch (e) {} }
    const driverQr = drv && drv.status === 'APPROVED' ? U.makeLink('driver', {
      kind: 'driver', driverId: drv.id, name: drv.name, phone: drv.phone, vehicleNo: drv.vehicleNo,
      vehicleModel: drv.vehicleModel, vehicleType: drv.vehicleType, licenseNo: drv.licenseNo,
      idProofType: drv.idProofType, idProofNo: drv.idProofNo, route: drv.route, mileage: drv.mileage,
      preferredRate: Number(drv.preferredRate || 12), approved: true,
      photoUrl: drv.photoUrl, licenseUrl: drv.licenseUrl, idUrl: drv.idUrl, vehicleUrl: drv.vehicleUrl
    }) : '';
    S.driverQrLink = driverQr;
    const initials = esc(((u && u.name) || 'MP').split(' ').map((x) => x[0]).slice(0, 2).join('').toUpperCase());
    const stats = StoreStats();
    const badge = drv ? (drv.status === 'APPROVED' ? 'Verified driver' : drv.status === 'PENDING' ? 'Driver pending' : 'Driver ' + drv.status) : (u ? 'Passenger' : 'Guest');
    return `${setupBanner()}
      <div class="profile-top"><span class="back-btn" data-act="nav" data-to="#/home">←</span><h1>Profile</h1></div>
      <section class="card profile-card">
        <div class="profile-avatar">${initials}</div>
        <div class="profile-id">
          <h2>${esc(u ? u.name : 'Guest user')}</h2>
          <div class="muted">${esc(u ? (u.email || U.maskPhone(u.phone)) : 'No account')}</div>
          <span class="pill ${drv && drv.status === 'APPROVED' ? '' : 'warn'}">${esc(badge)}</span>
        </div>
        <a class="icon-btn" href="#/auth" aria-label="Account"><i data-lucide="settings"></i></a>
      </section>

      ${drv ? `
      <section class="card vehicle-card">
        <div class="vehicle-img">${drv.vehicleUrl ? `<a href="${esc(drv.vehicleUrl)}" target="_blank" rel="noopener"><img src="${driveThumb(drv.vehicleUrl)}" alt="Vehicle photo" loading="lazy" /></a>` : '<div class="vehicle-placeholder">🛺</div>'}</div>
        <div class="plate-chip">${esc(drv.vehicleNo || 'NO PLATE')}</div>
        <div class="vehicle-meta">
          <div><b>${esc(drv.vehicleType || 'Auto')}</b><span>Type</span></div>
          <div><b>${esc(drv.vehicleModel || '—')}</b><span>Model</span></div>
          <div><b>${esc(drv.mileage || '—')}</b><span>km/l</span></div>
        </div>
      </section>

      <section class="card">
        <div class="section-line"><h3>License</h3><span class="pill">${esc(statusLabel(drv.status))}</span></div>
        <div class="fare-line"><span>Number</span><b>${esc(drv.licenseNo || '—')}</b></div>
        ${drv.licenseUrl ? `<div class="doc-thumb wide"><a href="${esc(drv.licenseUrl)}" target="_blank" rel="noopener"><img src="${driveThumb(drv.licenseUrl)}" alt="Driving licence" loading="lazy" /><span>View licence</span></a></div>` : ''}
        <div class="admin-docs">${[['ID proof', drv.idUrl], ['Photo', drv.photoUrl]].map(([label, url]) => url
          ? `<a class="doc-thumb sm" href="${esc(url)}" target="_blank" rel="noopener"><img src="${driveThumb(url)}" alt="${label}" loading="lazy" /><span>${label}</span></a>` : '').join('')}</div>
      </section>` : ''}

      <section class="card">
        <h3 style="margin-bottom:10px">Account</h3>
        <div class="fare-line"><span>Preferred rate</span><b>${U.rate((u && u.preferredRate) || 12)}/km</b></div>
        <div class="fare-line"><span>UPI</span><b>${esc((u && u.upiId) || '—')}</b></div>
        <div class="fare-line"><span>Trips</span><b>${stats.count}</b></div>
        <div class="fare-line"><span>Spent</span><b>${U.money(stats.totalSpent)}</b></div>
        <div class="grid" style="grid-template-columns:1fr 1fr;gap:8px;margin-top:12px">
          <a class="btn btn-ghost" href="#/auth">Manage account</a>
          <a class="btn btn-ghost" href="#/settings">Settings</a>
        </div>
      </section>

      ${driverQr ? `<section class="card" style="margin-top:14px"><h3 style="margin-bottom:8px">Your driver QR</h3><p class="muted" style="font-size:13px">Passengers scan this to see your approved details and preferred rate.</p>
        <div id="driverQr" class="qr-real" style="width:180px;height:180px;margin:12px auto"></div>
        <p class="muted" style="font-size:12px;text-align:center">Scan with any phone camera to view your driver profile</p>
        ${shareHTML(driverQr)}</section>` : ''}`;
  }

  function StoreStats() {
    try {
      const rides = JSON.parse(localStorage.getItem('mp2.rides') || '[]');
      const totalSpent = rides.reduce((a, r) => a + Number(r.fare || 0), 0);
      return { count: rides.length, totalSpent };
    } catch (e) { return { count: 0, totalSpent: 0 }; }
  }

  async function renderAbout() {
    return `<div class="page-head"><img class="logo-circle" src="metrepi-logo.png" alt="" /><div><h1>MetrePi</h1><p>One commitment for your ride. Agree a per-km fare. No commission.</p></div></div>
      <div class="two"><section class="card"><h2>How to use</h2>
        <ol class="howto"><li><b>Create account</b> with name, phone, email + 4-digit PIN. OTP is emailed to you.</li>
        <li><b>Passenger:</b> on the map, pick pickup and drop, set your ₹/km, create a ride request, share the QR.</li>
        <li><b>Driver:</b> sign in, submit KYC + vehicle + licence + ID, wait for admin approval, enable GPS.</li>
        <li><b>Negotiate:</b> Approve, Counter, or Reject. Each counter has a 60-second timer. No round limit.</li>
        <li><b>Trip:</b> start, track live GPS, end. Fare = km × agreed rate. Pay cash or UPI directly. Rate the driver.</li>
        <li><b>Admin:</b> approve drivers in Admin. No commission is taken.</li></ol>
      </section><section class="card"><h2>About the maker</h2>
        <p class="muted" style="margin-top:8px">MetrePi is a community-friendly, commission-free fare agreement tool for auto-rickshaw commuters. It is a prototype: not a replacement for RTO-metered fares where regulated.</p>
        <p class="muted" style="margin-top:8px"><b>Built with</b> no-build static web, Leaflet + OpenStreetMap, Google Apps Script + Sheets + Drive, GitHub Pages + Actions.</p>
        <p class="muted" style="margin-top:8px">Open source. <a href="https://github.com/suryasticsai/MetrePi" target="_blank" rel="noopener">View on GitHub</a>.</p>
        <p class="muted" style="margin-top:8px;font-size:12px">Safety note: OTP is emailed, never sent by SMS. GPS is required for drivers; optional for passengers. No payment is held.</p>
      </section></div>`;
  }

  async function renderSettings() {
    const dark = localStorage.getItem('mp2.theme') === 'dark';
    return `${setupBanner()}
      <div class="page-head"><div><h1>Settings</h1><p>Backend, sharing, theme.</p></div></div>
      <div class="two"><div>
        <section class="card">
          <div class="driver"><img class="logo-circle sm" src="metrepi-logo.png" alt="" /><div style="flex:1"><div class="t" style="font-weight:800">MetrePi Cloud</div>
            <div class="s" style="font-size:13px">Google Sheets · Drive · email OTP</div></div>
            <span class="conn" id="connChip2"><i></i><span>${S.conn === true ? 'Connected' : S.conn === false ? 'Offline' : 'Checking…'}</span></span></div>
          <p class="muted" style="font-size:13px;margin:10px 0">The Apps Script connection is configured by your administrator. Its address is never shown in the app.</p>
          <button class="btn btn-ghost btn-block" data-act="test-backend">Test connection</button>
        </section>
        <section class="card" style="margin-top:14px"><h3 style="margin-bottom:10px">Appearance</h3>
          <div class="row"><div><div class="t">Dark mode</div><div class="s">Easy on the eyes</div></div><label class="switch" style="margin-left:auto"><input type="checkbox" data-act="toggle-dark" ${dark ? 'checked' : ''}><span></span></label></div>
        </section>
        <section class="card" style="margin-top:14px"><h3 style="margin-bottom:10px">Share link base</h3>
          <div class="field"><label>App URL used inside QR codes</label><input class="input" id="appUrl" value="${esc(API.getAppUrl())}" /></div>
          <button class="btn btn-ghost btn-block" data-act="save-appurl">Save app URL</button>
          <p class="muted" style="font-size:13px;margin-top:8px">QR codes contain this URL plus all ride details, so a scan opens the right page directly.</p>
        </section>
      </div><div><section class="card"><h3 style="margin-bottom:10px">What is stored where</h3>
        <div class="fare-line"><span>Accounts & sessions</span><b>Users / Sessions</b></div>
        <div class="fare-line"><span>OTP codes</span><b>EmailOTP</b></div>
        <div class="fare-line"><span>Driver KYC</span><b>Drivers + Google Drive</b></div>
        <div class="fare-line"><span>Rides & offers</span><b>Rides / Offers</b></div>
        <div class="fare-line"><span>GPS pings</span><b>LocationPings</b></div>
        <div class="fare-line"><span>SOS / disputes</span><b>SOS / Disputes</b></div>
        <p class="muted" style="font-size:12px;margin-top:10px">Change <code>ADMIN_PHONES</code> in code.gs to your own number, then redeploy.</p>
      </section><section class="card" style="margin-top:14px"><h3>Prototype notice</h3><p class="muted" style="font-size:13px">OTP codes are emailed. Tokens are bearer tokens in localStorage; the Web App is public. Harden before real use. See <code>app/BACKEND_SETUP.md</code>.</p>
        <a class="btn btn-ghost btn-block" href="../index.html" style="margin-top:10px">Open the untouched demo</a></section>
      </div></div>`;
  }

  /* ---------------- Binding ---------------- */
  async function refreshThread(rideId) {
    if (!rideId || !API.configured()) return;
    try {
      const info = await API.getRide(rideId);
      const r = info.ride || {};
      const pill = document.getElementById('rideStatusPill');
      if (pill && r.status) { pill.textContent = statusLabel(r.status); pill.className = 'pill' + (r.status === 'PENDING' ? ' warn' : ''); }
      const banner = document.getElementById('agreedBanner');
      if (banner) {
        const locked = ['AGREED', 'IN_PROGRESS', 'COMPLETED'].includes(r.status);
        banner.hidden = !locked;
        if (locked) banner.innerHTML = `Rate agreed: <b>${U.rate(r.agreedRate || r.rate)}/km</b> · ${esc(statusLabel(r.status))}`;
      }
      if (r.status && r.status !== 'PENDING') {
        document.querySelectorAll('[data-act="approve"],[data-act="reject"]').forEach((b) => { b.disabled = true; });
        document.querySelectorAll('[data-act="negotiate"]').forEach((b) => { b.disabled = true; });
      }
      // once agreed, re-render so the start-OTP card appears without a manual reload
      if (['AGREED', 'IN_PROGRESS'].includes(r.status) && !document.querySelector('.otp-card') && !document.getElementById('startOtp')) { go(); return; }
    } catch (e) {}
    try {
      const o = await API.getRideOffers(rideId);
      const offers = Array.isArray(o) ? o : (o.offers || []);
      const box = document.getElementById('liveThread');
      if (box) box.innerHTML = offersHTML(offers);
      const latest = offers.slice().reverse().filter((x) => String(x.status) === 'OPEN')[0];
      if (latest) {
        const inp = document.getElementById('offerRate');
        if (inp && document.activeElement !== inp) inp.value = Number(latest.rate).toFixed(1);
        const lo = document.getElementById('latestOffer');
        if (lo) lo.innerHTML = `Latest counter: <b>${U.rate(latest.rate)}/km</b> by ${esc(latest.role || latest.actor || 'user')}`;
        const ap = document.querySelector('[data-act="approve"]');
        if (ap) ap.textContent = 'Approve ₹' + Number(latest.rate).toFixed(1);
      }
    } catch (e) {}
    try {
      const msgs = await API.listMessages(rideId);
      const log = document.getElementById('chatLog');
      if (log) { log.innerHTML = messagesHTML(msgs, isDriver() ? 'driver' : 'passenger'); log.scrollTop = log.scrollHeight; }
    } catch (e) {}
  }

  function bindView(path, q) {
    if (path === 'map') setTimeout(initMap, 0);
    if (path === 'profile' && S.driverQrLink) drawDriverQr();
    if (path === 'scan') { if (stateAutoScan) setTimeout(startScan, 0); }
    if (path === 'ride') { setTimeout(initLiveMap, 0); if (isDriver()) startTracking(); startPolling(); }
    if (path === 'invite' && S.shareRideId && API.configured()) every(4000, () => refreshThread(S.shareRideId));

    const from = $('#fromSearch');
    if (from) from.addEventListener('input', () => { S.target = 'pick'; searchPlaces(from.value, 'pick', '#suggestions'); });
    const rateIn = $('#rateInput');
    if (rateIn) { rateIn.addEventListener('change', () => setRateUI(rateIn.value)); rateIn.addEventListener('input', () => { /* allow typing; apply on change */ }); }
    const homeRateIn = $('#homeRateInput'); if (homeRateIn) homeRateIn.addEventListener('change', () => { const r = Math.min(25, Math.max(8, +Number(homeRateIn.value).toFixed(1) || 12)); persistRate(r); go(); });
    const to = $('#toSearch');
    if (to) to.addEventListener('input', () => { S.target = 'drop'; searchPlaces(to.value, 'drop', '#suggestionsTo'); });
    // pressing Enter / leaving a From/To field runs the search
    [from, to].forEach((el) => { if (el) { el.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); doSearchOnce(); } }); el.addEventListener('change', () => doSearchOnce()); } });
    document.querySelectorAll('[data-file-input]').forEach((inp) => {
      inp.addEventListener('change', () => {
        const st = document.getElementById(inp.id + 'Status'); if (!st) return;
        const f = inp.files && inp.files[0];
        if (!f) { st.innerHTML = '<span class="muted">No file added</span>'; return; }
        st.innerHTML = `<span class="file-name" title="${esc(f.name)}">${esc(f.name)}</span>
          <a class="link" data-act="view-file" data-for="${inp.id}">View</a>
          <button class="link" data-act="pick-file" data-for="${inp.id}">Change</button>`;
      });
    });
    const chatMsg = $('#chatMsg'); if (chatMsg) chatMsg.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); const btn = document.querySelector('[data-act="send-chat"]'); if (btn) btn.click(); } });
    // OTP six-box auto-advance
    document.querySelectorAll('.otp-box').forEach((box) => { box.addEventListener('input', () => { box.value = box.value.replace(/\D/g,'').slice(0,1); if (box.value) { const next = box.nextElementSibling; if (next && next.classList.contains('otp-box')) next.focus(); } }); box.addEventListener('keydown', (e) => { if (e.key === 'Backspace' && !box.value) { const prev = box.previousElementSibling; if (prev && prev.classList.contains('otp-box')) prev.focus(); } }); });
    document.querySelectorAll('[data-login-role]').forEach((b) => b.addEventListener('click', () => { document.querySelectorAll('[data-login-role]').forEach((x) => x.classList.toggle('on', x === b)); S.loginRole = b.dataset.loginRole; }));
    document.querySelectorAll('[data-signup-role]').forEach((b) => b.addEventListener('click', () => { document.querySelectorAll('[data-signup-role]').forEach((x) => x.classList.toggle('on', x === b)); S.signupRole = b.dataset.signupRole; }));
    document.querySelectorAll('[data-login-mode]').forEach((b) => b.addEventListener('click', () => { document.querySelectorAll('[data-login-mode]').forEach((x) => x.classList.toggle('on', x === b)); const inp = $('#loginNumber'); if (inp) inp.placeholder = b.dataset.loginMode === 'phone' ? 'Enter Phone Number' : 'Enter Email Address'; const lab = $('#loginLabel'); if (lab) lab.textContent = b.dataset.loginMode === 'phone' ? 'Phone Number' : 'Email Address'; }));
    document.querySelectorAll('[data-verify-mode]').forEach((b) => b.addEventListener('click', () => { document.querySelectorAll('[data-verify-mode]').forEach((x) => x.classList.toggle('on', x === b)); }));
  }
  let stateAutoScan = false;

  function drawDriverQr() {
    const box = $('#driverQr');
    if (!box || typeof QRCode === 'undefined' || !S.driverQrLink) return;
    box.innerHTML = '';
    new QRCode(box, { text: S.driverQrLink, width: 180, height: 180, colorDark: '#000000', colorLight: '#ffffff' });
  }
  async function startScan() {
    const el = $('#scanner');
    if (!el || typeof Html5Qrcode === 'undefined') return;
    stopScan();
    el.innerHTML = '<div id="reader" class="reader"></div><div class="scanner-cap">Point at a MetrePi QR</div>';
    S.scan = new Html5Qrcode('reader');
    try {
      await S.scan.start({ facingMode: 'environment' }, { fps: 10, qrbox: 220 }, (text) => {
        const parsed = U.parseScanned(text);
        stopScan();
        if (!parsed.data) { toast('Not a MetrePi QR'); return; }
        const code = parsed.code || U.b64url(U.pack(parsed.data));
        location.hash = '#/' + parsed.type + '?d=' + code;
        if (parseRoute().path === parsed.type) go();
      }, () => {});
    } catch (e) { toast('Camera unavailable — paste the link instead'); }
  }

  /* ---------------- Map ---------------- */
  async function initMap() {
    const el = $('#map');
    if (!el || typeof L === 'undefined') return;
    if (S.map) { S.map.remove(); S.map = null; }
    S.map = L.map(el, { zoomControl: false }).setView(GUNTUR, 14);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap contributors' }).addTo(S.map);
    L.control.zoom({ position: 'bottomright' }).addTo(S.map);
    S.markers = {};
    if (S.pick) S.markers.pick = L.marker([S.pick.lat, S.pick.lng]).addTo(S.map).bindPopup('📍 ' + S.pick.name);
    if (S.drop) S.markers.drop = L.marker([S.drop.lat, S.drop.lng]).addTo(S.map).bindPopup('🏁 ' + S.drop.name);
    drawRoute();
    S.map.on('click', (e) => setPoint(S.target, e.latlng.lat, e.latlng.lng));
    // long-press / right-click to choose a point; pair with Select pickup / Select drop
    let pressTimer = null;
    const el2 = (S.map.getContainer && S.map.getContainer()) || el;
    const startPress = (latlng) => { clearTimeout(pressTimer); pressTimer = setTimeout(() => { S.pendingLatLng = latlng; setPoint(S.target, latlng.lat, latlng.lng); toast('Point set as ' + S.target); }, 550); };
    const cancelPress = () => clearTimeout(pressTimer);
    el2.addEventListener('mousedown', (ev) => { if (!S.map.mouseEventToLatLng) return; const ll = S.map.mouseEventToLatLng(ev); startPress(ll); });
    el2.addEventListener('touchstart', (ev) => { if (!S.map.mouseEventToLatLng) return; if (ev.touches && ev.touches[0]) { const ll = S.map.mouseEventToLatLng(ev.touches[0]); startPress(ll); } }, { passive: true });
    el2.addEventListener('mouseup', cancelPress); el2.addEventListener('mousemove', cancelPress); el2.addEventListener('touchend', cancelPress); el2.addEventListener('touchmove', cancelPress);
    S.map.on('contextmenu', (e) => { setPoint(S.target, e.latlng.lat, e.latlng.lng); });
    setTimeout(() => S.map && S.map.invalidateSize(), 150);
    // Show nearby approved drivers; tapping a driver can send a request.
    S.driverMarkers = [];
    let drivers = [];
    if (API.configured()) { try { drivers = (await API.listDrivers()) || []; } catch (e) {} }
    drivers.slice(0, 8).forEach((d, i) => {
      const off = [0.004 + i * 0.0015, -0.003 + (i % 3) * 0.002];
      const ll = [GUNTUR[0] + off[0], GUNTUR[1] + off[1]];
      const m = L.marker(ll).addTo(S.map).bindPopup(`<b>${esc(d.name || 'Driver')}</b><br>${esc(d.vehicleType || 'Auto')} · ₹${Number(d.preferredRate || 12).toFixed(1)}/km<br><a href="#/driver?d=${U.b64url({ kind: 'driver', driverId: d.id, name: d.name, phone: d.phone, vehicleNo: d.vehicleNo, vehicleModel: d.vehicleModel, vehicleType: d.vehicleType, licenseNo: d.licenseNo, idProofType: d.idProofType, idProofNo: d.idProofNo, route: d.route, rate: d.preferredRate || 12, approved: true })}">Request ride</a>`);
      m.on('click', () => { S.selectedDriver = d.id; });
      S.driverMarkers.push(m);
    });
    const chip = $('#nearbyChip'); if (chip) chip.textContent = drivers.length ? `🛺 ${drivers.length} driver${drivers.length === 1 ? '' : 's'} nearby` : 'No drivers nearby';
  }
  function drawRoute() {
    if (!S.map) return;
    if (S.routeLine) { S.map.removeLayer(S.routeLine); S.routeLine = null; }
    if (S.pick && S.drop) {
      const road = S.roadGeo && S.roadGeo.length > 1;
      S.routeLine = L.polyline(road ? S.roadGeo : [[S.pick.lat, S.pick.lng], [S.drop.lat, S.drop.lng]], {
        color: '#0f6b5c', weight: 6, opacity: .9, lineCap: 'round',
        dashArray: road ? null : '2 10'
      }).addTo(S.map);
      S.map.fitBounds([[S.pick.lat, S.pick.lng], [S.drop.lat, S.drop.lng]], { padding: [60, 60] });
    }
  }
  async function setPoint(kind, lat, lng) {
    let name = '';
    try {
      const r = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&addressdetails=1&zoom=18&lat=${lat}&lon=${lng}`);
      const j = await r.json();
      if (j && j.display_name) name = j.display_name.split(',').slice(0, 3).join(',').trim();
      else if (j && j.address) name = [j.address.road, j.address.suburb || j.address.neighbourhood, j.address.city || j.address.town].filter(Boolean).join(', ');
    } catch (e) {}
    if (!name) name = `Pinned location ${lat.toFixed(4)}, ${lng.toFixed(4)}`;
    const pt = { lat, lng, name };
    S[kind] = pt; S.roadKm = null; S.roadGeo = null; savePlace(pt);
    U.setDraft(kind === 'pick' ? { pick: pt } : { drop: pt });
    if (S.map) {
      if (S.markers[kind]) S.map.removeLayer(S.markers[kind]);
      S.markers[kind] = L.marker([lat, lng]).addTo(S.map).bindPopup((kind === 'pick' ? '📍 ' : '🏁 ') + name);
      drawRoute();
    }
    const chip = $(`#${kind}Chip`), label = $(`#${kind === 'pick' ? 'pick' : 'drop'}Label`);
    if (kind === 'pick' && $('#fromSearch')) $('#fromSearch').value = name; if (kind === 'drop' && $('#toSearch')) $('#toSearch').value = name;
    if (chip) chip.textContent = (kind === 'pick' ? '📍 Pickup: ' : '🏁 Drop: ') + name.slice(0, 24);
    if (label) label.textContent = name;
    updateMeter();
    if (S.pick && S.drop) { S.roadKm = await roadKmAsync(S.pick, S.drop); updateMeter(); drawRoute(); }
  }
  function routeKm(a, b) {
    if (!a || !b) return 0;
    try {
      if (window.turf && turf.distance && turf.point) {
        const km = turf.distance(turf.point([a.lng, a.lat]), turf.point([b.lng, b.lat]), { units: 'kilometers' });
        return +km.toFixed(1);
      }
    } catch (e) {}
    return +(Math.abs(a.lat - b.lat) * 111 + Math.abs(a.lng - b.lng) * 100).toFixed(1);
  }
  let rateSaveTimer = null;
  function persistRate(r) {
    const rate = Math.min(25, Math.max(8, +Number(r).toFixed(1)));
    U.setDraft({ rate }); S.draft = U.draft;
    if (S.user) {
      clearTimeout(rateSaveTimer);
      rateSaveTimer = setTimeout(() => { API.registerUser({ preferredRate: rate }).then((u) => { if (u) { API.setUser(u); S.user = u; } }).catch(() => {}); }, 700);
    }
    return rate;
  }
  function setRateUI(r) {
    const rate = Math.min(25, Math.max(8, +Number(r).toFixed(1)));
    persistRate(rate);
    const inp = $('#rateInput'); if (inp) inp.value = rate.toFixed(1);
    updateMeter();
  }
  function calculateFair() {
    const km = (S.roadKm != null && S.pick && S.drop) ? S.roadKm : routeKm(S.pick, S.drop);
    if (S.pick && S.drop) { U.setDraft({ km }); S.draft = U.draft; }
    const dist = $('#distLabel'); if (dist) dist.textContent = (km || S.draft.km || 0).toFixed(1) + ' km';
    updateMeter();
    toast('Fair price calculated: ' + U.rate(S.draft.rate) + '/km · ' + U.money((km || S.draft.km || 0) * S.draft.rate));
  }
  async function roadKmAsync(a, b) {
    if (!a || !b) return 0;
    try {
      const url = `https://router.project-osrm.org/route/v1/driving/${a.lng},${a.lat};${b.lng},${b.lat}?overview=full&geometries=geojson`;
      const r = await fetch(url);
      const j = await r.json();
      if (j && j.routes && j.routes[0]) {
        const rt = j.routes[0];
        if (rt.geometry && rt.geometry.coordinates) S.roadGeo = rt.geometry.coordinates.map(([lng, lat]) => [lat, lng]);
        return +(rt.distance / 1000).toFixed(1);
      }
    } catch (e) {}
    S.roadGeo = null;
    return routeKm(a, b);
  }
  function updateMeter() {
    if (!S.pick || !S.drop) return;
    const d = S.draft;
    const typed = Number(($('#rateInput') && $('#rateInput').value) || d.rate || 12);
    if (isFinite(typed) && typed > 0) { d.rate = Math.min(25, Math.max(8, +typed.toFixed(1))); }
    const km = (S.roadKm != null && S.pick && S.drop) ? S.roadKm : routeKm(S.pick, S.drop);
    U.setDraft({ km }); S.draft = U.draft;
    const slot = $('#meterSlot'); if (slot) slot.innerHTML = meterHTML(km, S.draft.rate);
    const dist = $('#distLabel'); if (dist) dist.textContent = km.toFixed(1) + ' km';
    const rateLbl = $('#rateLabel'); if (rateLbl) rateLbl.textContent = U.rate(S.draft.rate) + '/km';
  }
  async function searchPlaces(q, target, boxId) {
    const box = $(boxId || '#suggestions');
    if (!box || !q || q.length < 3) { if (box) box.hidden = true; return; }
    try {
      const r = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&q=${encodeURIComponent(q)}`);
      const rows = await r.json();
      box.innerHTML = rows.map((x, i) => `<button class="suggestion" data-act="choose-place" data-i="${i}" data-target="${target || S.target}">${esc(x.display_name)}</button>`).join('');
      S.suggestions = rows; box.hidden = false;
      ['#suggestions', '#suggestionsTo', '#suggestionsAny'].forEach((id) => { const b = $(id); if (b && id !== (boxId || '#suggestions')) b.hidden = true; });
    } catch (e) { box.hidden = true; }
  }
  async function searchOne(query, kind) {
    if (!query || query.trim().length < 3) return false;
    try {
      const r = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&q=${encodeURIComponent(query.trim())}`);
      const rows = await r.json(); const x = rows && rows[0];
      if (!x) return false;
      await setPoint(kind, Number(x.lat), Number(x.lon));
      return true;
    } catch (e) { return false; }
  }
  async function doSearchOnce() {
    const fromQ = ($('#fromSearch') && $('#fromSearch').value.trim()) || '';
    const toQ = ($('#toSearch') && $('#toSearch').value.trim()) || '';
    if (!fromQ && !toQ) { toast('Enter From and/or To'); return; }
    if (fromQ) await searchOne(fromQ, 'pick');
    if (toQ) await searchOne(toQ, 'drop');
    if (S.pick && S.drop) { S.roadKm = await roadKmAsync(S.pick, S.drop); updateMeter(); drawRoute(); }
    if (S.map && S.pick && S.drop) S.map.fitBounds([[S.pick.lat,S.pick.lng],[S.drop.lat,S.drop.lng]], { padding: [60,60] });
    toast('Map updated');
  }
  async function createRide() {
    if (!API.configured()) { toast('Set the backend URL in Settings first'); nav('settings'); return; }
    if (!S.pick || !S.drop) { toast('Pick pickup and drop on the map'); return; }
    updateMeter();
    const d = U.draft;
    const rate = Number(d.rate || 12), km = Number(d.km || 0);
    const payload = {
      passengerName: (S.user && S.user.name) || 'Guest', passengerPhone: myPhone(),
      from: S.pick.name, to: S.drop.name, fromLat: S.pick.lat, fromLng: S.pick.lng,
      toLat: S.drop.lat, toLng: S.drop.lng, km, rate, etaMin: U.eta(km), mode: d.mode, driverId: S.selectedDriver || ''
    };
    try {
      const r = await API.createRide(payload);
      const link = U.makeLink('invite', Object.assign({}, payload, {
        kind: 'request', id: r.id, rideId: r.id, expiresAt: r.expiresAt, createdAt: Date.now(), passengerName: payload.passengerName,
        passengerPhone: payload.passengerPhone, mode: d.mode, qrToken: r.qrToken
      }));
      localStorage.setItem('mp2.lastRide', r.id);
      localStorage.setItem('mp2.lastRideLink', link);
      const slot = $('#createdSlot');
      if (slot) slot.innerHTML = `<div class="card" style="margin-top:14px;text-align:center"><div class="muted" style="font-size:12px">Show this QR to your driver · expires in ${deadlineHTML(r.expiresAt)}</div>
        <div id="rideQr" class="qr-real" style="width:220px;height:220px;margin:10px auto"></div>
        <p class="muted" style="font-size:12px">Scan with any phone camera to open this request</p>
        ${shareHTML(link)}
        <a class="btn btn-ghost btn-block" href="${esc(link)}" style="margin-top:8px">Open request & negotiate</a></div>`;
      const qr = $('#rideQr');
      if (qr && typeof QRCode !== 'undefined') new QRCode(qr, { text: link, width: 220, height: 220, colorDark: '#000000', colorLight: '#ffffff', correctLevel: QRCode.CorrectLevel.L });
      toast('Request created · QR ready'); pushNotification('Ride request created', 'Share the QR with a driver.');
    } catch (e) { toast(e.message); }
  }

  /* ---------------- Live tracking ---------------- */
  function startTracking() {
    if (!navigator.geolocation) { toast('Geolocation unavailable'); return; }
    let last = 0;
    S.watchId = navigator.geolocation.watchPosition((pos) => {
      const t = Date.now();
      if (t - last < 5000) return;
      last = t;
      const c = pos.coords;
      if (S.map && S.meMarker) S.meMarker.setLatLng([c.latitude, c.longitude]);
      API.saveLocation({ rideId: S.activeRide || localStorage.getItem('mp2.activeRide'), lat: c.latitude, lng: c.longitude, ts: t }).catch(() => {});
    }, () => toast('Location permission denied'), { enableHighAccuracy: true, maximumAge: 3000, timeout: 10000 });
  }
  async function initLiveMap() {
    const el = $('#liveMap');
    if (!el || typeof L === 'undefined') return;
    S.liveMap = L.map(el).setView(GUNTUR, 14);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap contributors' }).addTo(S.liveMap);
    S.liveMarker = null;
    await pollLocations();
  }
  async function pollLocations() {
    const id = S.activeRide || localStorage.getItem('mp2.activeRide');
    if (!id) return;
    try {
      const rows = await API.getLocations(id);
      const last = rows[rows.length - 1];
      if (last && S.liveMap) {
        const ll = [Number(last.lat), Number(last.lng)];
        if (S.liveMarker) S.liveMarker.setLatLng(ll); else S.liveMarker = L.marker(ll).addTo(S.liveMap).bindPopup('🛺 Driver');
        S.liveMap.setView(ll, 15);
      }
    } catch (e) {}
    if ($('#liveClock')) {
      const r = S.liveRide;
      if (r && r.startAt) $('#liveClock').textContent = U.fmtTime((Date.now() - Number(r.startAt)) / 1000);
    }
  }
  function startPolling() { S.poll = setInterval(pollLocations, 4000); timers.push(S.poll); }

  /* ---------------- Actions ---------------- */
  document.addEventListener('click', (e) => {
    const nb = e.target.closest('[data-act="toggle-notif"]');
    if (nb) { const m = $('#notifMenu'); if (m) { m.hidden = !m.hidden; if (!m.hidden) { const box = $('#notifList'); if (box) box.innerHTML = getNotifs().map((n) => `<div class="notif-item"><div class="t">${esc(n.title)}</div><div class="s">${esc(n.body)}</div><div class="when">${U.when(n.at)}</div></div>`).join('') || '<p class="muted" style="font-size:13px">No new notifications.</p>'; } } const dot = $('#notifDot'); if (dot) dot.hidden = true; e.stopPropagation(); return; }
    if (e.target.closest('[data-act="close-notif"]')) { const m = $('#notifMenu'); if (m) m.hidden = true; return; }
    const b = e.target.closest('[data-act="toggle-avatar"]');
    const act = e.target.closest('[data-act]') && e.target.closest('[data-act]').dataset.act;
    if (act === 'login-link') { nav('auth'); if ($('#avatarMenu')) $('#avatarMenu').hidden = true; }
    if (e.target.closest('#avatarMenu') && act) { const m=$('#avatarMenu'); if(act==='logout'){API.logout();S.user=null;toast('Signed out');go();if(m)m.hidden=true;} else if(act==='toggle-dark'){localStorage.setItem('mp2.theme', localStorage.getItem('mp2.theme')==='dark'?'light':'dark');applyTheme();if(m)m.innerHTML=avatarMenuHTML();} else if(act==='signout'){API.logout();S.user=null;toast('Signed out');if(m)m.hidden=true;go();} else if(act==='goto-income'){nav('requests');if(m)m.hidden=true;} }
    if (b) { const m = $('#avatarMenu'); if (m) { m.hidden = !m.hidden; m.innerHTML = avatarMenuHTML(); } e.stopPropagation(); }
    else { const m = $('#avatarMenu'); if (m && !e.target.closest('#avatarMenu')) m.hidden = true; const n = $('#notifMenu'); if (n && !e.target.closest('#notifMenu') && !e.target.closest('#notifBtn')) n.hidden = true; }
  });
  view.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const act = b.dataset.act, id = b.dataset.id || '';
    const busyLabel = SUBMIT_LABELS[act];
    if (busyLabel) beginBusy(b, busyLabel);
    try {
      if (act === 'target') { S.target = b.dataset.target; toast('Now tap the map to set ' + S.target); }
      else if (act === 'clear-points') { S.pick = S.drop = null; U.setDraft({ pick: null, drop: null, km: 0 }); go(); }
      else if (act === 'rate-down' || act === 'rate-up') {
        const d = U.draft;
        const cur = Number((($('#rateInput') && $('#rateInput').value)) || d.rate || 12);
        const r = Math.min(25, Math.max(8, +(cur + (act === 'rate-up' ? 0.5 : -0.5)).toFixed(1)));
        setRateUI(r);
      }
      else if (act === 'calculate-fare') {
        if (S.pick && S.drop) S.roadKm = await roadKmAsync(S.pick, S.drop);
        updateMeter(); calculateFair();
      }
      else if (act === 'mode') { U.setDraft({ mode: b.dataset.mode }); $$('[data-act="mode"]').forEach((x) => x.classList.toggle('on', x === b)); }
      else if (act === 'choose-place') {
        const x = S.suggestions[Number(b.dataset.i)];
        const tgt = b.dataset.target || S.target;
        if (x) { await setPoint(tgt, Number(x.lat), Number(x.lon)); if (S.map) S.map.setView([Number(x.lat), Number(x.lon)], 15); ['#suggestions','#suggestionsTo','#suggestionsAny'].forEach((id) => { const bb=$(id); if(bb) bb.hidden=true; }); }
      }
      else if (act === 'locate-me') {
        navigator.geolocation.getCurrentPosition((p) => setPoint(S.target, p.coords.latitude, p.coords.longitude), () => toast('Location unavailable'));
      }
      else if (act === 'create-ride') await createRide();
      else if (act === 'copy-link' || act === 'share-copy') { await navigator.clipboard.writeText(b.dataset.link || ''); toast('Link copied'); }
      else if (act === 'share-wa') { window.open('https://wa.me/?text=' + encodeURIComponent(b.dataset.link || ''), '_blank'); }
      else if (act === 'share-native') { if (navigator.share) { try { await navigator.share({ title: 'MetrePi ride', url: b.dataset.link }); } catch (e) {} } else { await navigator.clipboard.writeText(b.dataset.link || ''); toast('Link copied'); } }
      else if (act === 'start-scan' || act === 'stop-scan') { stateAutoScan = act === 'start-scan'; if (act === 'stop-scan') stopScan(); else await startScan(); }
      else if (act === 'open-link') { const v = $('#linkInput').value.trim(); const p = U.parseScanned(v); if (!p.data) { toast('Invalid link'); return; } const code = p.code || U.b64url(U.pack(p.data)); location.hash = '#/' + p.type + '?d=' + code; if (parseRoute().path === p.type) go(); }
      else if (act === 'view-request') { location.hash = '#/invite?d=' + U.b64url({ id, rideId: id }); if (parseRoute().path === 'invite') go(); }
      else if (act === 'negotiate') { S.negotiateRide = id; go(); }
      else if (act === 'approve') await decide(id, 'approve', b.dataset.token);
      else if (act === 'reject') await decide(id, 'reject', b.dataset.token);
      else if (act === 'send-offer') {
        const rateV = Number($('#offerRate').value);
        const r = await API.sendOffer(id, rateV, 'counter', b.dataset.token || (S.qrPayload && S.qrPayload.qrToken) || ''); S.negotiateRide = null;
        try { await API.sendMessage({ rideId: id, text: 'Counter offer ' + U.rate(rateV) + '/km', by: isDriver() ? 'driver' : 'passenger', name: (S.user && S.user.name) || (isDriver() ? 'Driver' : 'Passenger') }); } catch (e) {}
        toast('Counter sent'); go();
      }
      else if (act === 'accept-offer') { await API.acceptOffer(id, b.dataset.offer); toast('Offer accepted'); go(); }
      else if (act === 'start-trip') {
        if (isDriver() && navigator.geolocation) {
          // Driver GPS is mandatory; passenger GPS is not.
          try { await new Promise((res, rej) => navigator.geolocation.getCurrentPosition(res, rej, { enableHighAccuracy: true, timeout: 8000 })); }
          catch (e) { toast('Driver must enable GPS to start the trip'); return; }
        }
        if (isDriver()) { S.otpFor = id; go(); return; }
        const r = await API.startTrip(id); S.activeRide = id; localStorage.setItem('mp2.activeRide', id); S.liveRide = r; toast('Trip started'); nav('ride');
      }
      else if (act === 'start-trip-confirm') {
        const otp = ($('#startOtp') && $('#startOtp').value.trim()) || '';
        if (!/^\d{6}$/.test(otp)) { toast('Enter the 6-digit OTP'); return; }
        const r = await API.startTrip(id, otp); S.otpFor = null; S.activeRide = id; localStorage.setItem('mp2.activeRide', id); S.liveRide = r; toast('Trip started'); nav('ride');
      }
      else if (act === 'start-with-otp') {
        const otp = ($('#startOtp') && $('#startOtp').value.trim()) || '';
        if (!/^\d{6}$/.test(otp)) { toast('Enter the 6-digit OTP'); return; }
        const r = await API.startTrip(id, otp); S.activeRide = id; localStorage.setItem('mp2.activeRide', id); S.liveRide = r; toast('Ride started'); nav('ride');
      }
      else if (act === 'open-trip') { S.activeRide = id; localStorage.setItem('mp2.activeRide', id); S.liveRide = (await API.getRide(id)).ride; nav('ride'); }
      else if (act === 'end-trip') { await API.endTrip(id, 0); localStorage.removeItem('mp2.activeRide'); S.activeRide = null; stopTracking(); toast('Trip ended · fare saved'); pushNotification('Trip ended', 'Fare saved to history.'); nav('requests'); }
      else if (act === 'sos') { await API.logEvent('sos', { rideId: S.activeRide }); toast('SOS logged'); }
      else if (act === 'home-rate-down' || act === 'home-rate-up') {
        const inp = $('#homeRateInput');
        const cur = Number((inp && inp.value) || U.draft.rate || 12);
        const r = Math.min(25, Math.max(8, +(cur + (act === 'home-rate-up' ? 0.5 : -0.5)).toFixed(1)));
        persistRate(r);
        if (inp) inp.value = r.toFixed(1);
        go();
      }
      else if (act === 'rate-trip') { await API.logEvent('driver_rating', { rideId: id, stars: Number(b.dataset.stars) }); toast(`Thanks! Rated ${b.dataset.stars} ★`); }
      else if (act === 'pay-upi') {
        try {
          const info = await API.getRide(id); const r = info.ride || {}; const drv = info.driver || {};
          const payee = drv.upiId || ''; if (!payee) { toast('Driver UPI not available'); return; }
          const u = await API.upiLink(payee, r.finalFare || r.fare || '', drv.name || 'MetrePi driver');
          if (u && u.upi) location.href = u.upi;
        } catch (e) { toast(e.message); }
      }
      else if (act === 'track') { S.activeRide = id; localStorage.setItem('mp2.activeRide', id); S.liveRide = (await API.getRide(id)).ride; nav('ride'); }
      else if (act === 'login-pin') {
        const login = $('#loginNumber').value.trim(), pin = $('#loginPin').value.trim();
        const r = await API.loginWithPin(login, pin); API.setToken(r.token); API.setUser(r.user); S.user = r.user; if (r.user && r.user.preferredRate) U.setDraft({ rate: Number(r.user.preferredRate) }); localStorage.setItem('mp2.login', login); toast('Logged in'); if (S.loginRole === 'driver') go(); else nav('home');
      }
      else if (act === 'login-otp-start') {
        const login = $('#loginNumber').value.trim();
        let r;
        if (/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(login)) { r = await API.sendOtpEmail(login, 'login'); }
        else { r = await API.sendOtpLogin(login); }
        localStorage.setItem('mp2.login', login); toast('OTP sent to your registered mail'); pushNotification('OTP sent', 'Check your registered email for the code.');
      }
      else if (act === 'login-otp-verify') {
        const login = $('#loginNumber').value.trim(), code = $('#loginOtpCode').value.trim();
        let r;
        if (/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(login)) { r = await API.verifyOtp(login, code); }
        else { r = await API.verifyOtp('', code, { phone: login }); }
        API.setToken(r.token); API.setUser(r.user); S.user = r.user; if (r.user && r.user.preferredRate) U.setDraft({ rate: Number(r.user.preferredRate) }); localStorage.setItem('mp2.login', login); toast('Logged in'); if (S.loginRole === 'driver') go(); else nav('home');
      }
      else if (act === 'send-verify-otp') {
        const target = $('#verifyTarget').value.trim();
        if (/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(target)) await API.sendOtpEmail(target, 'login'); else await API.sendOtpLogin(target);
        toast('OTP sent'); startOtpCountdown('verifyOtpResend');
      }
      else if (act === 'verify-login') {
        const target = $('#verifyTarget').value.trim(), code = combineOtp('verifyOtp');
        let r; if (/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(target)) r = await API.verifyOtp(target, code); else r = await API.verifyOtp('', code, { phone: target });
        API.setToken(r.token); API.setUser(r.user); S.user = r.user; toast('Logged in'); nav('home');
      }
      else if (act === 'send-signup-otp') {
        const name = $('#regName').value.trim(), phone = ($('#regPhone') ? $('#regPhone').value.trim() : '').replace(/\D/g,'').slice(-10), email = $('#regEmail').value.trim();
        const pin = $('#regPin').value.trim(), pin2 = $('#regPin2').value.trim();
        if (pin !== pin2) { toast('PINs do not match'); return; }
        if (!/^\d{4}$/.test(pin)) { toast('PIN must be 4 digits'); return; }
        const r = await API.sendOtpSignup({ name, phone, email }); localStorage.setItem('mp2.email', email); toast('OTP sent to your mail'); pushNotification('OTP sent', 'Check your registered email for the code.'); startOtpCountdown('regOtpResend');
      }
      else if (act === 'signup') {
        const name = $('#regName').value.trim(), phoneRaw = $('#regPhone') ? $('#regPhone').value.trim() : '', email = $('#regEmail').value.trim();
        const phone = phoneRaw.replace(/\D/g,'').slice(-10);
        const pin = $('#regPin').value.trim(), pinConfirm = $('#regPin2').value.trim(), code = combineOtp('regOtp');
        const r = await API.registerWithOtp({ name, phone, email, pin, pinConfirm, code });
        API.setToken(r.token); API.setUser(r.user); S.user = r.user; localStorage.setItem('mp2.email', email); localStorage.setItem('mp2.phone', phone); toast('Account created · verified'); const wantsDriver = S.signupRole === 'driver' || S.signupRole === 'both'; nav(wantsDriver ? 'auth' : 'welcome');
      }
      else if (act === 'logout') { API.logout(); S.user = null; toast('Signed out'); go(); }
      else if (act === 'save-user') { const u = await API.registerUser({ name: $('#userName').value.trim(), upiId: $('#userUpi').value.trim() }); API.setUser(u); S.user = u; toast('Profile saved'); go(); }
      else if (act === 'register-driver') {
        // validate (safe reads; never throw on missing field)
        const g = (id) => { const el = $(id); return (el && el.value) ? String(el.value).trim() : ''; };
        const pick = (id) => { const el = $(id); return el && el.files && el.files[0] ? el.files[0] : null; };
        const btn = b;
        const restoreBtn = () => { if (btn) { btn.disabled = false; btn.classList.remove('btn-loading'); btn.style.removeProperty('--p'); btn.textContent = 'Submit for approval'; } };
        if (!g('#drvName')) { toast('Name is required'); return; }
        if (!g('#drvVehicleNo')) { toast('Vehicle number is required'); return; }
        if (!g('#drvLicense')) { toast('License number is required'); return; }
        if (!g('#drvIdNo')) { toast('ID proof number is required'); return; }
        const files = { photo: pick('#fPhoto'), license: pick('#fLicense'), id: pick('#fId'), vehicle: pick('#fVehicle') };
        const missing = Object.keys(files).filter((k) => !files[k]);
        if (missing.length) { toast('Please upload all documents: ' + missing.join(', ')); return; }
        if (btn) setBtnProgress(btn, 'Uploading documents… 0/4', 0);
        startProgress();
        try {
          const docs = {};
          let done = 0;
          for (const k in files) {
            const up = await API.uploadFile(files[k]);
            docs[k + 'FileId'] = up.fileId; docs[k + 'Url'] = up.url;
            done++;
            setBtnProgress(btn, `Uploading documents… ${done}/4`, (done / 4) * 90);
          }
          setBtnProgress(btn, 'Submitting for approval…', 95);
          await API.registerDriver(Object.assign({
            name: g('#drvName'), vehicleNo: g('#drvVehicleNo'),
            vehicleModel: g('#drvModel'), vehicleType: g('#drvType') || 'Auto',
            licenseNo: g('#drvLicense'), idProofType: g('#drvIdType') || 'Aadhaar',
            idProofNo: g('#drvIdNo'), route: g('#drvRoute'),
            mileage: Number(g('#drvMileage')) || '', preferredRate: Number(g('#drvRate')) || 12
          }, docs));
          toast('Submitted for admin approval'); pushNotification('KYC submitted', 'Admin will review your documents.'); restoreBtn(); go();
        } catch (e) { finishProgress(); restoreBtn(); toast('Could not submit: ' + e.message); }
      }
      else if (act === 'send-chat') {
        const input = $('#chatMsg'); const text = input ? input.value.trim() : '';
        if (!text) { toast('Type a message'); return; }
        await API.sendMessage({ rideId: b.dataset.id, text: text, by: isDriver() ? 'driver' : 'passenger', name: (S.user && S.user.name) || (isDriver() ? 'Driver' : 'Passenger') });
        if (input) input.value = '';
        await refreshThread(b.dataset.id);
      }
      else if (act === 'pick-file') { const inp = document.getElementById(b.dataset.for); if (inp) inp.click(); }
      else if (act === 'view-file') {
        const inp = document.getElementById(b.dataset.for); const f = inp && inp.files && inp.files[0];
        if (!f) { toast('No file added'); return; }
        window.open(URL.createObjectURL(f), '_blank');
      }
      else if (act === 'admin-decision') { await API.adminApprove(id, b.dataset.yes === '1'); toast('Decision saved'); go(); }
      else if (act === 'admin-notify') { const msg = ($('#adminNotifyMsg') && $('#adminNotifyMsg').value.trim()) || ''; if (!msg) { toast('Message required'); return; } await API.adminNotify({ title: 'MetrePi', body: msg, target: b.dataset.target || 'all' }); toast('Notification sent'); }
      else if (act === 'admin-approve-ride') { const r = await API.getRide(id); const ride = r.ride || {}; await API.sendOffer(id, ride.agreedRate || ride.rate || 12, 'approve'); toast('Ride approved'); go(); }
      else if (act === 'save-backend') { const inp = $('#backendUrl'); if (inp) { API.setUrl(inp.value.trim()); toast('Saved'); go(); } }
      else if (act === 'save-appurl') { API.setAppUrl($('#appUrl').value.trim()); toast('App URL saved'); go(); }
      else if (act === 'test-backend') { await checkBackend(); go(); toast(S.conn ? 'Backend connected ✅' : 'Backend not reachable'); }
      else if (act === 'toggle-dark') { localStorage.setItem('mp2.theme', b.checked ? 'dark' : 'light'); applyTheme(); }
    } catch (err) { toast(err.message); } finally { if (busyLabel) endBusy(b); }
  });

  async function decide(id, kind, token) {
    let rideId = id;
    if (!rideId) {
      const p = S.qrPayload || {};
      const d = U.draft;
      rideId = (await API.createRide({
        passengerName: (S.user && S.user.name) || 'Guest', passengerPhone: myPhone(),
        from: (d.pick && d.pick.name) || 'Shared QR', to: (d.drop && d.drop.name) || (p.route || 'Driver QR'),
        fromLat: d.pick ? d.pick.lat : '', fromLng: d.pick ? d.pick.lng : '',
        toLat: d.drop ? d.drop.lat : '', toLng: d.drop ? d.drop.lng : '',
        km: d.km || 0, rate: Number(p.rate || p.preferredRate || 12),
        driverId: p.driverId || '', driverName: p.name || ''
      })).id;
    }
    const rateV = ($('#offerRate') && Number($('#offerRate').value)) || Number((S.qrPayload && S.qrPayload.rate) || 0);
    const qrToken = token || (S.qrPayload && S.qrPayload.qrToken) || '';
    await API.sendOffer(rideId, rateV, kind, qrToken);
    const role = isDriver() ? 'driver' : 'passenger';
    const who = (S.user && S.user.name) || (role === 'driver' ? 'Driver' : 'Passenger');
    try { await API.sendMessage({ rideId: rideId, text: (kind === 'approve' ? 'Approved at ' : 'Rejected ') + U.rate(rateV) + '/km', by: role, name: who }); } catch (e) {}
    toast(kind === 'approve' ? 'Request approved · rate locked' : 'Request rejected');
    go();
  }

  applyTheme();
  window.addEventListener('hashchange', () => go());
  if (!location.hash) location.hash = '#/home';
  go();
  checkBackend();
})();
