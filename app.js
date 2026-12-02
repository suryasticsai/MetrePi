/* MetrePi — working app (local-first + optional Google Sheets backend).
   Files: index.html, styles.css, store.js, engine.js, data.js, app.js, code.gs */
(function () {
  const Store = window.MetrePiStore;
  const MP = window.MetrePi;
  const B = MP.backend;
  const engine = MP.createEngine(onEngineEvent);

  const MAX_ROUNDS = engine.MAX_ROUNDS;
  const RATE = Store.RATE;
  const $ = (s, r = document) => r.querySelector(s);
  const view = $('#view');
  const toastEl = $('#toast');
  const money = (v) => `₹${Number(v || 0).toFixed(2)}`;
  const fmtTime = (s) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmtDate = (iso) => new Date(iso).toLocaleString([], { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  const roadKm = (to) => +(2 + (String(to).length % 10) * 0.7).toFixed(1);

  let timers = [];
  let toastTimer = null;
  function clearTimers() { timers.forEach(clearInterval); timers = []; }
  function every(ms, fn) { const t = setInterval(fn, ms); timers.push(t); return t; }
  function toast(msg) { toastEl.textContent = msg; toastEl.classList.add('show'); clearTimeout(toastTimer); toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2600); }
  function onEngineEvent(name, st, data) {
    if (name === 'expired') toast((data === 'qr' ? 'QR expired' : 'Offer timed out') + '. Request again.');
    if (name === 'max_rounds') toast('Maximum 3 rounds. Accept or cancel.');
    if (name === 'agreed') toast('Rate agreed: ' + money(data) + '/km. Locked.');
    if (name === 'completed') {
      Store.addRide(data);
      B.pushRide(data); B.pushEvent('trip_completed', { rideId: data.id, fare: data.fare });
      toast('Trip ended · ' + money(data.fare));
    }
    if (name === 'driver_joined') B.pushEvent('driver_joined', { rideId: st.rideId });
    if (name === 'requested') B.pushEvent('ride_requested', { rideId: st.rideId, km: st.distanceKm, rate: st.rate });
  }

  const pages = { home: renderHome, map: renderMap, scan: renderScan, ride: renderRide, profile: renderProfile, settings: renderSettings };
  function currentRoute() { const r = (location.hash || '#/home').replace('#/', '').split('?')[0]; return pages[r] ? r : 'home'; }
  function go() {
    const route = currentRoute();
    document.querySelectorAll('[data-nav]').forEach((a) => a.classList.toggle('active', a.dataset.nav === route));
    view.innerHTML = pages[route]();
    view.focus({ preventScroll: true });
    window.scrollTo(0, 0);
    bind(route);
  }
  const navigate = (to) => { location.hash = '#/' + to; if (currentRoute() === to) go(); };

  /* ---------- Views ---------- */

  function renderHome() {
    const s = Store.stats();
    const p = Store.getProfile();
    const rides = Store.getRides();
    const last = rides[0];
    return `
      <div class="page-head">
        <div><h1>Good day, ${esc(p.name.split(' ')[0])} 👋</h1><p>Agree a fair per-km rate before you ride.</p></div>
        <a class="btn btn-primary" href="#/map">+ New ride</a>
      </div>
      <section class="hero">
        <h1>Where to today?</h1>
        <p>Set your drop, agree a per-km rate, and show the QR to your driver. Zero commission.</p>
        <div class="cta">
          <a class="btn btn-primary" href="#/map">Book a ride</a>
          <a class="btn btn-ghost" href="#/scan">Scan driver QR</a>
        </div>
        <span class="deco">🛺</span>
      </section>
      <div class="stats" style="margin-top:14px">
        <div class="card stat"><div class="k">Rides</div><div class="v">${s.count}</div><div class="d">local + sheet</div></div>
        <div class="card stat"><div class="k">Total spent</div><div class="v">${money(s.totalSpent)}</div><div class="d">direct to driver</div></div>
        <div class="card stat"><div class="k">Avg rate</div><div class="v">₹${s.avgRate}<small style="font-size:13px">/km</small></div><div class="d">Band ₹${RATE.floor}–${RATE.ceiling}</div></div>
        <div class="card stat"><div class="k">Distance</div><div class="v">${s.totalKm}<small style="font-size:13px"> km</small></div><div class="d">dummy distance demo</div></div>
      </div>
      <div class="dash-grid" style="margin-top:14px">
        <section class="card">
          <div class="page-head" style="margin:0 0 12px"><h3>Recent trips</h3><a class="muted" href="#/ride" style="font-size:13px;font-weight:700">View all →</a></div>
          <div class="list">${rides.length ? rides.slice(0, 8).map((r) => `
            <div class="row"><div class="ico">🛺</div>
              <div><div class="t">${esc(r.to)}</div><div class="s">${esc(r.from)} · ${esc(fmtDate(r.at || r.date))}</div></div>
              <div class="end">${money(r.fare)}<div class="s" style="font-weight:600">${r.km} km · ₹${r.rate}/km</div></div>
            </div>`).join('') : '<p class="muted">No trips yet. Book your first ride.</p>'}</div>
        </section>
        <div class="grid">
          <section class="card rate-card">
            <div class="muted" style="font-size:13px;font-weight:700">Your default rate</div>
            <div class="rate-big">₹${Number(Store.getSettings().defaultRate || 12).toFixed(1)} <small>/km</small></div>
            <div class="rate-bar"><i style="left:${Math.max(0, Math.min(100, ((Store.getSettings().defaultRate - RATE.floor) / (RATE.ceiling - RATE.floor)) * 100))}%"></i></div>
            <div class="rate-scale"><span>Floor ₹${RATE.floor}</span><span>Ceiling ₹${RATE.ceiling}</span></div>
            <p class="muted" style="font-size:13px">${last ? `Your last trip was ${money(last.fare)} for ${last.km} km at ₹${last.rate}/km.` : 'Set your rate in Settings.'}</p>
          </section>
          <section class="card"><h3 style="font-size:16px;margin-bottom:10px">Safety</h3>
            <div class="row"><div class="ico">🆘</div><div><div class="t">SOS & trip share</div><div class="s">Calls 112 and notifies your contact</div></div></div>
          </section>
        </div>
      </div>`;
  }

  function renderMap() {
    const st = engine.state;
    return `
      <div class="page-head">
        <div><h1>Map & ride</h1><p>Pick your drop, then agree a per-km rate.</p></div>
        <span class="pill">Route ${Number(st.distanceKm).toFixed(1)} km</span>
      </div>
      <div class="map-grid">
        <div>
          <div class="map-wrap">
            <div class="map" id="map"></div>
            <div class="map-search">
              <input class="input" id="drop" placeholder="Search drop location" value="${esc(st.to)}" aria-label="Drop location" />
              <button class="fab-btn" id="locate" aria-label="Recenter">◎</button>
            </div>
            <div class="map-overlay"><span class="chip">🛺 3 autos nearby</span><span class="chip">ETA 4 min</span></div>
          </div>
        </div>
        <aside class="sheet" id="sheet">${st.stage === 'idle' ? bookHTML() : negotiationHTML()}</aside>
      </div>`;
  }

  function bookHTML() {
    const st = engine.state;
    const pct = ((st.rate - RATE.floor) / (RATE.ceiling - RATE.floor)) * 100;
    return `
      <div class="meter">
        <div class="meter-head">Distance × Price = Estimate</div>
        <div class="meter-row">
          <div class="meter-cell"><span>Distance</span><b id="meterKm">${Number(st.distanceKm).toFixed(1)} km</b></div>
          <div class="meter-op">×</div>
          <div class="meter-cell"><span>Price</span><b id="meterRate">₹${Number(st.rate).toFixed(1)}/km</b></div>
          <div class="meter-op">=</div>
          <div class="meter-cell meter-total"><span>Estimate</span><b id="est">${money(engine.fare(st.distanceKm, st.rate))}</b></div>
        </div>
      </div>
      <div class="negotiate">
        <div class="negotiate-head"><span>Negotiation bar</span><span class="muted">Band ₹${RATE.floor} – ₹${RATE.ceiling}</span></div>
        <div class="adj" style="margin:6px 0 10px">
          <button id="dn" aria-label="Decrease">−</button>
          <div class="amt" id="amt">₹${Number(st.rate).toFixed(1)}<small>/km</small></div>
          <button id="up" aria-label="Increase">+</button>
        </div>
        <div class="rate-bar"><i style="left:${pct}%"></i></div>
        <div class="rate-scale"><span>₹${RATE.floor}</span><span>₹${RATE.ceiling}</span></div>
      </div>
      <div class="others">
        <div class="field"><label for="fromIn">From</label><input class="input" id="fromIn" value="${esc(st.from)}" aria-label="From" /></div>
        <div class="field"><label for="toIn">To</label><input class="input" id="toIn" value="${esc(st.to)}" aria-label="To" /></div>
        <div class="seg" role="tablist" style="margin-bottom:6px" id="modeSeg">
          ${['Auto', 'Shared', 'Cab'].map((m) => `<button class="${m === st.rideMode ? 'on' : ''}" data-mode="${m}">${m}</button>`).join('')}
        </div>
        <p class="muted" style="font-size:12px;margin:6px 0 12px;text-align:center">Distance is a dummy value. ${MAX_ROUNDS} rounds · 60 s per offer · no commission.</p>
        <button class="btn btn-primary btn-block" id="requestRide">Find a driver · QR</button>
      </div>`;
  }

  function negotiationHTML() {
    const st = engine.state;
    const pct = ((st.rate - RATE.floor) / (RATE.ceiling - RATE.floor)) * 100;
    const labels = { qr: 'QR generated', joined: 'Driver joined', offered: 'Waiting for driver', countered: 'Countered', agreed: 'Agreed', in_progress: 'Trip in progress', completed: 'Completed' };
    const idx = { requested: 0, qr: 1, joined: 2, offered: 3, countered: 3, agreed: 4, in_progress: 5, completed: 6 }[st.stage] || 0;
    const steps = ['Requested', 'QR', 'Joined', 'Offer', 'Agreed', 'Trip', 'Done'];
    const qrLeft = Math.max(0, Math.ceil(((st.qrExpiresAt || 0) - Date.now()) / 1000));
    const offLeft = Math.max(0, Math.ceil(((st.offerExpiresAt || 0) - Date.now()) / 1000));
    return `
      <div class="steps" style="margin-bottom:12px">${steps.map((s, i) => `<span class="${i < idx ? 'done' : i === idx ? 'on' : ''}">${s}</span>`).join('')}</div>
      <h3 style="margin-bottom:4px">${labels[st.stage] || st.stage}</h3>
      <p class="muted" style="font-size:13px;margin-bottom:12px">Round ${st.round} of ${MAX_ROUNDS} · ${esc(st.driver ? st.driver.name : 'Passenger')}</p>

      ${st.stage === 'qr' ? `
        <div class="card" style="text-align:center;margin-bottom:12px">
          <div id="passengerQr" class="qr-real" style="margin:0 auto;width:180px;height:180px"></div>
          <p style="margin-top:10px;font-weight:700">Show this to your driver</p>
          <p class="muted" style="font-size:13px">QR expires in <span class="timer" id="qrT">${fmtTime(qrLeft)}</span></p>
          <button class="btn btn-ghost btn-sm" id="simJoin" style="margin-top:10px">Simulate driver scan</button>
        </div>` : ''}

      ${['joined', 'offered', 'countered'].includes(st.stage) ? `
        <div class="card offer-box" style="margin-bottom:12px">
          <div class="muted" style="font-size:13px;font-weight:700">Current offer</div>
          <div class="amt" id="amt">₹${Number(st.rate).toFixed(1)}<small>/km</small></div>
          <div class="rate-bar" style="margin:12px 4px 4px"><i style="left:${pct}%"></i></div>
          <div class="rate-scale"><span>₹${RATE.floor}</span><span>₹${RATE.ceiling}</span></div>
          <div class="adj"><button id="dn" aria-label="Decrease">−</button><button id="up" aria-label="Increase">+</button></div>
          <p class="muted" style="font-size:13px;margin-top:10px">Offer expires in <span class="timer" id="offT">${fmtTime(offLeft)}</span></p>
        </div>
        <div class="grid" style="gap:8px">
          <button class="btn btn-primary btn-block" id="sendOffer">${st.stage === 'joined' ? 'Send offer' : 'Counter-offer'}</button>
          <button class="btn btn-ghost btn-block" id="driverAccept">Simulate driver accepts</button>
          <button class="btn btn-ghost btn-block" id="cancel" style="color:var(--danger)">Cancel ride</button>
        </div>
        <div class="chat" style="margin-top:12px">
          <div class="bubble them">Driver: Ok sir, ₹13 per km possible?</div>
          <div class="bubble me">Passenger: Let's do ₹${Number(st.rate).toFixed(1)} per km.</div>
        </div>` : ''}

      ${st.stage === 'agreed' ? `
        <div class="card offer-box" style="margin-bottom:12px">
          <div style="font-size:42px">✅</div><h3 style="margin-top:6px">Rate agreed</h3>
          <div class="amt" style="margin-top:6px">₹${Number(st.rate).toFixed(1)}<small>/km</small></div>
          <p class="muted" style="font-size:13px">Estimated fare ${money(engine.totalFare(st.distanceKm, st.rate))} · no further rate changes</p>
        </div>
        <a class="btn btn-primary btn-block" href="#/ride">Start trip</a>` : ''}

      ${st.stage === 'in_progress' ? `<a class="btn btn-primary btn-block" href="#/ride">View live trip</a>` : ''}
      ${st.stage === 'completed' ? `<a class="btn btn-primary btn-block" href="#/ride">View trip summary</a>` : ''}`;
  }

  function drawPassengerQr() {
    const box = $('#passengerQr');
    if (!box || typeof QRCode === 'undefined') return;
    box.innerHTML = '';
    const st = engine.state;
    const token = `metrepi|${st.rideId || ''}|${st.qrToken || ''}|${st.from}|${st.to}|${Number(st.rate).toFixed(1)}|${st.distanceKm}|${st.qrExpiresAt || ''}`;
    new QRCode(box, { text: token, width: 180, height: 180, colorDark: '#0f1b19', colorLight: '#ffffff', correctLevel: QRCode.CorrectLevel.M });
  }

  let leafletMap = null;
  const GUNTUR = [16.3067, 80.4365];
  const AU_COLLEGE = [16.4836, 80.5050];
  function initLeafletMap() {
    const el = $('#map');
    if (!el || typeof L === 'undefined') return;
    if (leafletMap) { leafletMap.remove(); leafletMap = null; }
    leafletMap = L.map(el, { zoomControl: false }).setView(GUNTUR, 14);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap contributors' }).addTo(leafletMap);
    L.control.zoom({ position: 'bottomright' }).addTo(leafletMap);
    L.marker(GUNTUR).addTo(leafletMap).bindPopup('You · ' + esc(engine.state.from));
    L.marker(AU_COLLEGE).addTo(leafletMap).bindPopup(esc(engine.state.to));
    L.polyline([GUNTUR, AU_COLLEGE], { color: '#0f6b5c', weight: 5, dashArray: '2 10' }).addTo(leafletMap);
    leafletMap.fitBounds([GUNTUR, AU_COLLEGE], { padding: [60, 60] });
    setTimeout(() => leafletMap && leafletMap.invalidateSize(), 150);
  }

  let scanner = null;
  function stopCameraScanner() {
    if (!scanner) return;
    try { scanner.stop().catch(() => {}).finally(() => { try { scanner.clear(); } catch (e) {} }); } catch (e) {}
    scanner = null;
  }
  function startCameraScanner() {
    const el = $('#scanner');
    if (!el || typeof Html5Qrcode === 'undefined') return;
    stopCameraScanner();
    el.innerHTML = '<div id="reader" class="reader"></div><div class="scanner-cap">Align passenger QR</div>';
    scanner = new Html5Qrcode('reader');
    scanner.start({ facingMode: 'environment' }, { fps: 10, qrbox: 220 },
      (text) => { stopCameraScanner(); handleScan(text); }, () => {})
      .catch(() => toast('Camera unavailable. Use Simulate scan.'));
  }
  function handleScan(text) {
    let parsed = null;
    try { parsed = JSON.parse(text); } catch (e) {
      if (text.indexOf('metrepi|') === 0) {
        const p = text.split('|');
        parsed = { rideId: p[1], qrToken: p[2], from: p[3], to: p[4], rate: Number(p[5]), km: Number(p[6]), qrExpiresAt: Number(p[7]) };
      }
    }
    if (parsed && parsed.from && parsed.to) {
      engine.setRoute({ from: parsed.from, to: parsed.to, distanceKm: parsed.km || roadKm(parsed.to), rideId: parsed.rideId });
      if (parsed.qrExpiresAt && Date.now() > parsed.qrExpiresAt) { toast('QR expired. Ask the passenger to try again.'); return; }
      if (parsed.rate) engine.setRate(parsed.rate);
    }
    engine.join(text);
    B.pushEvent('qr_scanned', { rideId: engine.state.rideId });
    navigate('scan'); toast('QR scanned. Request loaded.');
  }

  function renderScan() {
    const st = engine.state;
    const joined = ['joined', 'offered', 'countered', 'agreed', 'in_progress', 'completed'].includes(st.stage);
    return `
      <div class="page-head">
        <div><h1>Scan QR</h1><p>Drivers scan the passenger's one-time QR to join the ride.</p></div>
        <span class="pill ${B.hasBackend() ? '' : 'warn'}">${B.hasBackend() ? 'Driver mode · Sheet on' : 'Driver mode · local'}</span>
      </div>
      <div class="two">
        <section class="card">
          <div class="scanner" id="scanner"><div class="frame"><div class="laser"></div></div><div class="scanner-cap">Align the passenger's QR inside the frame</div></div>
          <div class="grid" style="margin-top:14px;grid-template-columns:1fr 1fr">
            <button class="btn btn-primary" id="simScan">Simulate scan</button>
            <button class="btn btn-ghost" id="torch">🔦 Torch</button>
          </div>
        </section>
        <section class="card">
          <h3 style="margin-bottom:10px">Ride request</h3>
          ${joined ? `
            <div class="fare-line"><span>From</span><b>${esc(st.from)}</b></div>
            <div class="fare-line"><span>Drop</span><b>${esc(st.to)}</b></div>
            <div class="fare-line"><span>Road distance</span><b>${Number(st.distanceKm).toFixed(1)} km</b></div>
            <div class="fare-line"><span>Passenger offer</span><b>₹${Number(st.rate).toFixed(1)}/km</b></div>
            <div class="fare-line"><span>Estimated fare</span><b>${money(engine.totalFare(st.distanceKm, st.rate))}</b></div>
            <p class="muted" style="font-size:12px;margin-top:8px">Round ${st.round} of ${MAX_ROUNDS}. No changes after agreement.</p>
            <div class="grid" style="grid-template-columns:1fr 1fr;margin-top:14px;gap:8px">
              <button class="btn btn-ghost" id="counter" ${st.stage === 'agreed' ? 'disabled' : ''}>Counter ₹${Math.min(RATE.ceiling, +(st.rate + 1).toFixed(1)).toFixed(1)}</button>
              <button class="btn btn-primary" id="accept" ${st.stage === 'agreed' ? 'disabled' : ''}>Accept</button>
            </div>
            ${st.stage === 'agreed' ? '<a class="btn btn-primary btn-block" href="#/ride" style="margin-top:8px">Start trip</a>' : ''}
          ` : '<p class="muted">No request scanned yet. Scan a passenger QR to see the drop, distance and offered rate.</p>'}
        </section>
      </div>`;
  }

  function renderRide() {
    const st = engine.state;
    const onTrip = st.stage === 'in_progress';
    const rideState = onTrip ? 'trip' : ['agreed', 'joined', 'offered', 'countered'].includes(st.stage) ? 'arriving' : 'none';
    const km = Number(st.tripKm || 0).toFixed(2);
    const d = st.driver || { name: 'Ravi Kumar', rating: 4.8, trips: 1240, vehicle: 'AP 07 AX 4821', maskedPhone: '•••• 1190', upiId: 'ravi•••@upi' };
    const rides = Store.getRides();
    return `
      <div class="page-head">
        <div><h1>Ride</h1><p>Live trip, driver details and your history.</p></div>
        ${onTrip ? '<span class="chip chip-live"><i></i> Live</span>' : ''}
      </div>
      <div class="dash-grid"><div class="grid">
        ${rideState === 'none' ? `<section class="card" style="text-align:center;padding:30px 20px"><div style="font-size:48px">🛺</div><h3 style="margin-top:8px">No active ride</h3><p class="muted" style="margin:6px 0 14px">Book a ride on the map and agree a rate to start.</p><a class="btn btn-primary" href="#/map">Go to map</a></section>` : ''}
        ${rideState === 'arriving' ? `
          <section class="card">
            <div class="driver"><div class="pic">🧔</div><div style="flex:1"><div style="font-weight:800">${esc(d.name)}</div><div class="muted" style="font-size:13px">Auto · ${d.rating} ★ · ${d.trips} trips</div></div><span class="plate">${esc(d.vehicle)}</span></div>
            <div class="fare-line" style="margin-top:12px"><span>Arriving in</span><b>3 min</b></div>
            <div class="fare-line"><span>Agreed rate</span><b>₹${Number(st.rate).toFixed(1)}/km</b></div>
            <div class="grid" style="grid-template-columns:1fr 1fr;margin-top:12px;gap:8px">
              <button class="btn btn-ghost" id="callDriver">📞 Masked ${esc(d.maskedPhone || '')}</button>
              <button class="btn btn-primary" id="startTrip">Start trip</button>
            </div>
          </section>` : ''}
        ${rideState === 'trip' ? `
          <section class="card trip-hero">
            <div class="t">Trip to ${esc(st.to)} · started ${new Date(st.tripStart).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</div>
            <div class="big-timer" id="tripClock">${fmtTime(st.tripSecs)}</div><div class="t">Elapsed time</div>
            <div class="metrics">
              <div><b id="tripKm">${km} km</b><span>Distance</span></div>
              <div><b>₹${Number(st.rate).toFixed(1)}</b><span>Per km</span></div>
              <div><b id="tripFare">${money(engine.fare(st.tripKm, st.rate))}</b><span>Running fare</span></div>
            </div>
            <div class="grid" style="grid-template-columns:1fr 1fr;gap:8px">
              <button class="btn btn-ghost" id="pauseTrip">⏸ Pause</button>
              <button class="btn btn-primary" id="endTrip">✓ End trip</button>
            </div>
          </section>
          <section class="card sos">
            <div class="driver"><div style="font-size:26px">🆘</div><div style="flex:1"><b>Emergency</b><div class="muted" style="font-size:13px">Calls 112 and notifies your contact</div></div></div>
            <button class="btn btn-danger" id="sosBtn" style="margin-top:12px;width:100%">Hold for SOS</button>
          </section>` : ''}
        ${st.stage === 'completed' && st.lastTrip ? `
          <section class="card trip-hero"><div style="font-size:42px">🎉</div><h3 style="margin-top:6px">Trip complete</h3>
            <div class="big-timer" style="font-size:34px;margin-top:6px">${money(st.lastTrip.fare)}</div>
            <div class="t">${st.lastTrip.km} km × ₹${Number(st.lastTrip.rate).toFixed(1)}/km · saved to history</div>
            <a class="btn btn-primary btn-block" href="#/map" style="margin-top:12px">Book another ride</a>
          </section>` : ''}
        <section class="card">
          <h3 style="margin-bottom:10px">Trip history ${B.hasBackend() ? '<button class="btn btn-ghost btn-sm" id="syncRides" style="float:right">Sync sheet</button>' : ''}</h3>
          <div class="list">${rides.length ? rides.slice(0, 12).map((r) => `
            <div class="row link" data-ride="${esc(r.id || r.to)}"><div class="ico">🛺</div>
              <div><div class="t">${esc(r.to)}</div><div class="s">${esc(fmtDate(r.at || r.date))} · ${r.km} km · ₹${Number(r.rate).toFixed(1)}/km</div></div>
              <div class="end">${money(r.fare)}</div></div>`).join('') : '<p class="muted">No trips yet.</p>'}</div>
        </section>
      </div><div class="grid">
        <section class="card">
          <h3 style="margin-bottom:10px">Fare breakdown</h3>
          <div class="fare-line"><span>Distance × rate</span><span>${Number(st.distanceKm).toFixed(1)} km × ₹${Number(st.rate).toFixed(1)}</span></div>
          <div class="fare-line"><b>Total</b><span class="fare-total">${money(engine.totalFare(st.distanceKm, st.rate))}</span></div>
          <p class="muted" style="font-size:12px;margin-top:10px">Pay driver directly: cash or UPI. MetrePi takes no commission.</p>
          <div class="grid" style="grid-template-columns:1fr 1fr;gap:8px;margin-top:12px">
            <button class="btn btn-ghost" id="cash">💵 Cash</button><button class="btn btn-ghost" id="upi">📲 UPI</button>
          </div>
        </section>
        <section class="card">
          <h3 style="margin-bottom:10px">Rate your driver</h3>
          <div class="seg" id="stars">${[1, 2, 3, 4, 5].map((n) => `<button data-star="${n}">★</button>`).join('')}</div>
          <button class="btn btn-ghost btn-block" id="report" style="margin-top:12px">Raise a dispute</button>
        </section>
      </div></div>`;
  }

  function renderProfile() {
    const p = Store.getProfile();
    const s = Store.stats();
    return `
      <div class="page-head"><div><h1>Profile</h1><p>Your details are masked to drivers.</p></div><button class="btn btn-ghost btn-sm" id="editProfile">Edit</button></div>
      <div class="two">
        <section class="card">
          <div class="profile-head"><div class="big-av">${esc((p.name || 'MP').split(' ').map((x) => x[0]).slice(0, 2).join(''))}</div>
            <div><h2 style="font-size:20px">${esc(p.name)}</h2><div class="muted" style="font-size:14px">${esc(p.phone ? '+91 ••••••' + p.phone.slice(-4) : '+91 •••• ••42')}</div><div class="verified">✔ Phone verified · ${esc(p.role || 'passenger')}</div></div></div>
          <div class="fare-line" style="margin-top:14px"><span>Emergency contact</span><b>${esc(p.emergencyContact || '—')} · ${esc(p.emergencyPhone ? '•••• ' + p.emergencyPhone.slice(-4) : '•••• 1190')}</b></div>
          <div class="fare-line"><span>Home area</span><b>${esc(p.homeArea)}</b></div>
          <div class="fare-line"><span>Preferred rate</span><b>₹${Number(p.preferredRate || 13).toFixed(1)} / km</b></div>
          <div class="fare-line"><span>UPI ID</span><b>${esc(p.upiId || '—')}</b></div>
          <div class="fare-line"><span>Member since</span><b>${esc(String(p.memberSince || '').slice(0, 10))}</b></div>
          <div class="fare-line"><span>Device ID</span><b style="font-size:12px">${esc(p.id)}</b></div>
        </section>
        <section class="card"><h3 style="margin-bottom:10px">Stats</h3><div class="stats">
          <div class="stat" style="box-shadow:none"><div class="k">Trips</div><div class="v">${s.count}</div></div>
          <div class="stat" style="box-shadow:none"><div class="k">Spent</div><div class="v">${money(s.totalSpent)}</div></div>
          <div class="stat" style="box-shadow:none"><div class="k">Distance</div><div class="v">${s.totalKm} km</div></div>
          <div class="stat" style="box-shadow:none"><div class="k">Disputes</div><div class="v">0</div></div>
        </div></section>
      </div>
      <h3 class="group-title" style="margin-top:18px">Driver view preview</h3>
      <section class="card"><div class="driver"><div class="pic">🧔</div><div style="flex:1"><div style="font-weight:800">Ravi Kumar</div><div class="muted" style="font-size:13px">Driver · 4.8 ★ · UPI ravi•••@upi</div></div><span class="pill">KYC verified</span></div>
        <div class="kyc" style="margin-top:14px">
          <div class="row"><div class="ico">🪪</div><div><div class="t">Driving licence</div><div class="s">Verified</div></div><div class="end">✔</div></div>
          <div class="row"><div class="ico">🚘</div><div><div class="t">Vehicle registration</div><div class="s">AP 07 AX 4821 · Auto</div></div><div class="end">✔</div></div>
          <div class="row"><div class="ico">🤳</div><div><div class="t">Phone & UPI ID</div><div class="s">Needed for payouts</div></div><div class="end">✔</div></div>
        </div></section>`;
  }

  function renderSettings() {
    const s = Store.getSettings();
    const p = Store.getProfile();
    const tg = (key, label, sub) => `<div class="row"><div><div class="t">${label}</div><div class="s">${sub}</div></div><label class="switch" style="margin-left:auto"><input type="checkbox" data-set="${key}" ${s[key] ? 'checked' : ''}><span></span></label></div>`;
    return `
      <div class="page-head"><div><h1>Settings</h1><p>Preferences, backend and legal.</p></div></div>
      <div class="two"><div>
        <div class="group-title">Ride preferences</div><div class="list">
          <div class="row"><div><div class="t">Default ride type</div><div class="s">Used when booking</div></div><div class="seg" style="margin-left:auto">${['Auto', 'Shared', 'Cab'].map((m) => `<button data-mode-set="${m}" class="${m === s.rideMode ? 'on' : ''}">${m}</button>`).join('')}</div></div>
          <div class="row" style="flex-direction:column;align-items:stretch">
            <div style="display:flex;justify-content:space-between"><div><div class="t">Default per-km offer</div><div class="s">Floor ₹${RATE.floor} · Ceiling ₹${RATE.ceiling}</div></div><b id="defRate">₹${Number(s.defaultRate || 12).toFixed(1)}</b></div>
            <input class="range" type="range" min="${RATE.floor}" max="${RATE.ceiling}" step="0.5" value="${s.defaultRate || 12}" id="defRange" aria-label="Default per-km offer" />
          </div>
          ${tg('night', 'Night surcharge', 'Optional, set per city')}
        </div>
        <div class="group-title">Safety</div><div class="list">
          ${tg('sos', 'SOS button', 'Calls 112 and notifies your contact')}
          ${tg('shareTrip', 'Share trip by default', 'Send a live link to family')}
          <div class="row"><div><div class="t">Emergency contact</div><div class="s">${esc(p.emergencyContact || '—')} · ${esc(p.emergencyPhone || '—')}</div></div><button class="btn btn-ghost btn-sm" id="editContact" style="margin-left:auto">Change</button></div>
        </div>
        <div class="group-title">Profile fields</div><div class="list">
          <div class="field"><label for="nameIn">Name</label><input class="input" id="nameIn" value="${esc(p.name)}" /></div>
          <div class="field"><label for="phoneIn">Phone</label><input class="input" id="phoneIn" value="${esc(p.phone)}" placeholder="10 digit number" /></div>
          <div class="field"><label for="ecIn">Emergency contact</label><input class="input" id="ecIn" value="${esc(p.emergencyContact)}" /></div>
          <div class="field"><label for="epIn">Emergency phone</label><input class="input" id="epIn" value="${esc(p.emergencyPhone)}" /></div>
          <div class="field"><label for="upiIn">UPI ID</label><input class="input" id="upiIn" value="${esc(p.upiId)}" placeholder="name@upi" /></div>
          <button class="btn btn-primary btn-block" id="saveProfileBtn">Save profile</button>
        </div>
      </div><div>
        <div class="group-title">Backend (Google Sheets)</div><div class="list">
          <div class="field"><label for="backendUrl">Apps Script Web App URL</label><input class="input" id="backendUrl" value="${esc(B.getBackendUrl())}" placeholder="https://script.google.com/macros/s/.../exec" /></div>
          <div class="grid" style="grid-template-columns:1fr 1fr;gap:8px">
            <button class="btn btn-primary" id="saveBackend">Save URL</button>
            <button class="btn btn-ghost" id="testBackend">Test connection</button>
          </div>
          <div class="grid" style="grid-template-columns:1fr 1fr;gap:8px;margin-top:6px">
            <button class="btn btn-ghost" id="syncProfileBtn">Sync profile</button>
            <button class="btn btn-ghost" id="syncRidesBtn">Sync rides</button>
          </div>
          <p class="muted" style="font-size:12px;margin-top:8px">${B.hasBackend() ? '✅ Backend URL set. Data syncs to your Sheet.' : 'Offline/local mode. Add a Web App URL from code.gs to sync.'}</p>
        </div>
        <div class="group-title">App</div><div class="list">
          ${tg('notify', 'Notifications', 'Offer and trip updates')}
          <div class="row"><div><div class="t">Language</div><div class="s">${esc(s.locale)}</div></div><select class="input" data-set-select="locale" style="margin-left:auto;width:auto">${['English', 'Telugu', 'Hindi'].map((l) => `<option ${l === s.locale ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
          ${tg('dark', 'Dark mode', 'Preview only')}
        </div>
        <div class="group-title">Legal & about</div><div class="list">
          <a class="row link" href="#/settings" data-legal="terms"><div class="ico">📄</div><div class="t">Terms of service</div><div class="end">›</div></a>
          <a class="row link" href="#/settings" data-legal="privacy"><div class="ico">🔒</div><div class="t">Privacy policy</div><div class="end">›</div></a>
          <a class="row link" href="https://github.com/suryasticsai/MetrePi" target="_blank" rel="noopener"><div class="ico">💻</div><div class="t">Source on GitHub</div><div class="end">↗</div></a>
          <div class="row"><div class="ico">ℹ️</div><div><div class="t">Version</div><div class="s">0.2.0 · working prototype</div></div></div>
        </div>
        <button class="btn btn-danger btn-block" id="signout" style="margin-top:18px">Sign out</button>
        <button class="btn btn-ghost btn-block" id="resetData" style="margin-top:8px">Reset all local data</button>
      </div></div>`;
  }

  /* ---------- Behaviour ---------- */
  function on(id, fn) { const el = document.getElementById(id); if (el) el.addEventListener('click', fn); }
  function val(id) { const el = document.getElementById(id); return el ? el.value.trim() : ''; }
  function rerenderMapSheet() { const sheet = $('#sheet'); if (sheet) sheet.innerHTML = engine.state.stage === 'idle' ? bookHTML() : negotiationHTML(); }
  function refreshTimers() {
    clearTimers();
    const st = engine.state;
    if (st.stage === 'qr') every(1000, () => {
      st.qrLeft = Math.max(0, Math.ceil((st.qrExpiresAt - Date.now()) / 1000));
      const el = $('#qrT'); if (el) el.textContent = fmtTime(st.qrLeft);
      if (st.qrLeft <= 0) { engine.qrExpired(); rerenderMapSheet(); go(); }
    });
    if (['joined', 'offered', 'countered'].includes(st.stage)) every(1000, () => {
      st.offerLeft = Math.max(0, Math.ceil((st.offerExpiresAt - Date.now()) / 1000));
      const el = $('#offT'); if (el) el.textContent = fmtTime(st.offerLeft);
      if (st.offerLeft <= 0) { engine.offerTimeout(); rerenderMapSheet(); go(); }
    });
    if (st.stage === 'in_progress' && st.tripStart) every(1000, () => {
      engine.tick();
      const c = $('#tripClock'); if (c) c.textContent = fmtTime(st.tripSecs);
      const k = $('#tripKm'); if (k) k.textContent = Number(st.tripKm).toFixed(2) + ' km';
      const f = $('#tripFare'); if (f) f.textContent = money(engine.fare(st.tripKm, st.rate));
    });
  }

  function bind(route) {
    clearTimers();
    if (route === 'map') {
      setTimeout(initLeafletMap, 0);
      const rebind = () => {
        const fromIn = $('#fromIn'), toIn = $('#toIn'), drop = $('#drop');
        if (fromIn) fromIn.addEventListener('change', () => { engine.setRoute({ from: fromIn.value.trim() || engine.state.from }); rerenderMapSheet(); rebind(); });
        if (toIn) toIn.addEventListener('change', () => { const to = toIn.value.trim() || engine.state.to; engine.setRoute({ to, distanceKm: roadKm(to) }); rerenderMapSheet(); rebind(); });
        if (drop) drop.addEventListener('change', () => { const to = drop.value.trim() || engine.state.to; engine.setRoute({ to, distanceKm: roadKm(to) }); go(); });
        on('dn', () => { engine.adjust(-RATE.step); rerenderMapSheet(); rebind(); });
        on('up', () => { engine.adjust(RATE.step); rerenderMapSheet(); rebind(); });
        on('requestRide', () => { engine.request(); rerenderMapSheet(); drawPassengerQr(); rebind(); refreshTimers(); toast('QR ready. Show to your driver.'); });
        on('simJoin', () => { engine.join(); rerenderMapSheet(); rebind(); refreshTimers(); toast('Driver joined. Send your offer.'); });
        on('sendOffer', () => { const label = $('#sendOffer').textContent.trim(); engine.offer(label.indexOf('Counter') === 0 ? 'driver' : 'passenger'); rerenderMapSheet(); rebind(); refreshTimers(); });
        on('driverAccept', () => { engine.accept(); rerenderMapSheet(); rebind(); clearTimers(); });
        on('cancel', () => { engine.cancel(); rerenderMapSheet(); rebind(); clearTimers(); go(); });
        document.querySelectorAll('#modeSeg button').forEach((b) => b.addEventListener('click', () => { engine.state.rideMode = b.dataset.mode; Store.setSettings({ rideMode: b.dataset.mode }); go(); }));
      };
      on('locate', () => { if (leafletMap) leafletMap.fitBounds([GUNTUR, AU_COLLEGE], { padding: [60, 60] }); toast('Map recentered'); });
      rebind();
      if (engine.state.stage === 'qr') drawPassengerQr();
      refreshTimers();
    }

    if (route === 'scan') {
      setTimeout(startCameraScanner, 0);
      on('simScan', () => { handleScan(''); });
      on('torch', () => toast('Torch toggled (needs camera)'));
      on('counter', () => { engine.setRate(Math.min(RATE.ceiling, engine.state.rate + 1)); engine.offer('driver'); B.pushEvent('counter', { rideId: engine.state.rideId, rate: engine.state.rate }); go(); toast('Counter-offer sent'); });
      on('accept', () => { engine.accept(); go(); });
    }

    if (route === 'ride') {
      on('startTrip', () => { engine.startTrip(); B.pushEvent('trip_start', { rideId: engine.state.rideId }); go(); });
      on('pauseTrip', () => { clearTimers(); toast('Trip paused'); });
      on('endTrip', () => { clearTimers(); const trip = engine.endTrip(); if (trip) { B.pushRide(trip); B.pushEvent('trip_saved', { rideId: trip.id, fare: trip.fare }); } go(); });
      on('sosBtn', () => { B.pushEvent('sos', { rideId: engine.state.rideId, tripId: engine.state.rideId }); toast('SOS logged to sheet (demo)'); });
      on('callDriver', () => toast('Masked call connecting…'));
      on('cash', () => toast('Marked paid in cash'));
      on('upi', async () => {
        if (!B.hasBackend()) { toast('Set a backend URL to generate a UPI link'); return; }
        try { const r = await B.call('upiLink', {}, { payee: Store.getProfile().upiId || 'ravi@upi', amount: engine.totalFare(engine.state.distanceKm, engine.state.rate), note: 'MetrePi ride' }); if (r && r.upi) { location.href = r.upi; toast('Opening UPI app…'); } } catch (e) { toast('UPI link failed: ' + e.message); }
      });
      on('report', () => { B.pushEvent('dispute', { rideId: engine.state.rideId, reason: 'demanded more' }); toast('Dispute logged to sheet'); });
      on('syncRides', async () => { await B.pullRides(); go(); toast('Rides synced from sheet'); });
      document.querySelectorAll('[data-star]').forEach((b) => b.addEventListener('click', () => toast(`Rated ${b.dataset.star} ★`)));
      refreshTimers();
    }

    if (route === 'profile') {
      on('editProfile', () => navigate('settings'));
    }

    if (route === 'settings') {
      document.querySelectorAll('[data-set]').forEach((i) => i.addEventListener('change', () => { Store.setSettings({ [i.dataset.set]: i.checked }); toast('Saved'); }));
      document.querySelectorAll('[data-set-select]').forEach((i) => i.addEventListener('change', () => { Store.setSettings({ locale: i.value }); go(); toast('Language saved'); }));
      document.querySelectorAll('[data-mode-set]').forEach((b) => b.addEventListener('click', () => { Store.setSettings({ rideMode: b.dataset.modeSet }); go(); }));
      const r = $('#defRange');
      if (r) r.addEventListener('change', () => { const rate = Store.clampRate(r.value); Store.setSettings({ defaultRate: rate }); $('#defRate').textContent = `₹${rate.toFixed(1)}`; toast('Default rate saved'); });
      on('saveProfileBtn', () => {
        Store.setProfile({ name: val('nameIn'), phone: val('phoneIn'), emergencyContact: val('ecIn'), emergencyPhone: val('epIn'), upiId: val('upiIn') });
        B.syncProfile(); go(); toast('Profile saved');
      });
      on('saveBackend', () => { B.setBackendUrl(val('backendUrl')); go(); toast(B.hasBackend() ? 'Backend URL saved' : 'Backend URL cleared'); });
      on('testBackend', async () => { toast(await B.ping() ? 'Backend OK ✅' : 'Backend not reachable (offline mode)'); });
      on('syncProfileBtn', async () => { await B.syncProfile(); toast('Profile synced to sheet'); });
      on('syncRidesBtn', async () => { await B.pullRides(); go(); toast('Rides synced from sheet'); });
      on('editContact', () => toast('Edit in Profile fields below'));
      on('signout', () => toast('Signed out (demo)'));
      on('resetData', () => { if (confirm('Erase all local data and trips?')) { localStorage.removeItem('metrepi.v1'); B.setBackendUrl(''); location.reload(); } });
      document.querySelectorAll('[data-legal]').forEach((a) => a.addEventListener('click', (e) => { e.preventDefault(); toast(a.dataset.legal === 'terms' ? 'Terms: fare agreement tool, no commission, pay direct.' : 'Privacy: local-first; sheet stores only your app data.'); }));
    }

    window.onbeforeunload = () => stopCameraScanner();
  }

  window.addEventListener('hashchange', () => { clearTimers(); stopCameraScanner(); go(); });
  if (!location.hash) location.hash = '#/home';
  go();
})();
