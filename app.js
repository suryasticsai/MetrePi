(() => {
  const RATE = { floor: 8, ceiling: 25, start: 12, step: 0.5 };
  const MAX_ROUNDS = 3;
  const OFFER_SECS = 60;
  const QR_SECS = 300;
  const $ = (s, r = document) => r.querySelector(s);
  const view = $('#view');
  const toastEl = $('#toast');

  const state = {
    rate: RATE.start,
    round: 1,
    offerLeft: OFFER_SECS,
    qrLeft: QR_SECS,
    stage: 'idle',
    from: 'Kothapet, Guntur',
    to: 'AU Engineering College',
    distanceKm: 4.2,
    tripStart: null,
    tripSecs: 0,
    rideMode: 'Auto',
    settings: { notify: true, sos: true, shareTrip: false, dark: false, night: false, locale: 'English' },
    rides: [
      { from: 'Kothapet, Guntur', to: 'AU Engineering College', date: '28 Nov · 8:10 AM', km: 6.4, fare: 83, mode: 'Auto', rate: 13 },
      { from: 'Brodipet', to: 'Guntur Railway Station', date: '27 Nov · 6:45 PM', km: 3.1, fare: 46, mode: 'Auto', rate: 14 },
      { from: 'Arundelpet', to: 'Pattabhipuram', date: '25 Nov · 9:20 AM', km: 5.0, fare: 70, mode: 'Auto', rate: 13 }
    ]
  };

  const fare = (km, rate) => +(km * rate).toFixed(2);
  const money = (v) => `₹${v.toFixed(2)}`;
  const roadKm = (to) => +(2 + (to.length % 10) * 0.7).toFixed(1);
  const fmtTime = (s) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
  const toast = (msg) => {
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => toastEl.classList.remove('show'), 2400);
  };

  const pages = {
    home: renderHome,
    map: renderMap,
    scan: renderScan,
    ride: renderRide,
    profile: renderProfile,
    settings: renderSettings
  };

  function currentRoute() {
    const r = (location.hash || '#/home').replace('#/', '').split('?')[0];
    return pages[r] ? r : 'home';
  }

  function go() {
    const route = currentRoute();
    document.querySelectorAll('[data-nav]').forEach((a) => {
      a.classList.toggle('active', a.dataset.nav === route);
    });
    view.innerHTML = pages[route]();
    view.focus({ preventScroll: true });
    window.scrollTo(0, 0);
    bind(route);
  }

  /* ---------- Views ---------- */

  function renderHome() {
    const last = state.rides[0];
    return `
      <div class="page-head">
        <div><h1>Good evening, Surya 👋</h1><p>Agree a fair per-km rate before you ride.</p></div>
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
        <div class="card stat"><div class="k">Rides this month</div><div class="v">14</div><div class="d">▲ 3 vs Oct</div></div>
        <div class="card stat"><div class="k">Total spent</div><div class="v">₹ 1,184</div><div class="d">Avg ₹ 84 / ride</div></div>
        <div class="card stat"><div class="k">Avg rate</div><div class="v">₹ 13.2<small style="font-size:13px">/km</small></div><div class="d">Within band ₹8–25</div></div>
        <div class="card stat"><div class="k">Distance</div><div class="v">62.4<small style="font-size:13px"> km</small></div><div class="d">Server-verified</div></div>
      </div>

      <div class="dash-grid" style="margin-top:14px">
        <section class="card">
          <div class="page-head" style="margin:0 0 12px"><h3>Recent trips</h3><a class="muted" href="#/ride" style="font-size:13px;font-weight:700">View all →</a></div>
          <div class="list">
            ${state.rides.map((r) => `
              <div class="row">
                <div class="ico">🛺</div>
                <div><div class="t">${r.to}</div><div class="s">${r.from} · ${r.date}</div></div>
                <div class="end">₹${r.fare}<div class="s" style="font-weight:600">${r.km} km · ₹${r.rate}/km</div></div>
              </div>`).join('')}
          </div>
        </section>

        <div class="grid">
          <section class="card rate-card">
            <div class="muted" style="font-size:13px;font-weight:700">Your usual rate</div>
            <div class="rate-big">₹13.0 <small>/km</small></div>
            <div class="rate-bar"><i style="left:37%"></i></div>
            <div class="rate-scale"><span>Floor ₹8</span><span>Ceiling ₹25</span></div>
            <p class="muted" style="font-size:13px">Your last trip was ₹${last.fare} for ${last.km} km at ₹${last.rate}/km.</p>
          </section>

          <section class="card">
            <h3 style="font-size:16px;margin-bottom:10px">Safety</h3>
            <div class="row">
              <div class="ico">🆘</div>
              <div><div class="t">SOS & trip share</div><div class="s">Calls 112 and notifies your emergency contact</div></div>
            </div>
          </section>
        </div>
      </div>`;
  }

  function renderMap() {
    const ride = state.stage !== 'idle';
    return `
      <div class="page-head">
        <div><h1>Map & ride</h1><p>Pick your drop, then agree a per-km rate.</p></div>
        <span class="pill">Route ${state.distanceKm} km</span>
      </div>
      <div class="map-grid">
        <div>
          <div class="map-wrap">
            <div class="map" id="map"></div>
            <div class="map-search">
                <input class="input" id="drop" placeholder="Search drop location" value="AU Engineering College" aria-label="Drop location" />
                <button class="fab-btn" id="locate" aria-label="Recenter">◎</button>
              </div>
              <div class="map-overlay">
                <span class="chip">🛺 3 autos nearby</span>
                <span class="chip">ETA 4 min</span>
              </div>
            </div>
          </div>
        </div>

        <aside class="sheet" id="sheet">${ride ? negotiationHTML() : bookHTML()}</aside>
      </div>`;
  }

  function bookHTML() {
    const pct = ((state.rate - RATE.floor) / (RATE.ceiling - RATE.floor)) * 100;
    return `
      <div class="meter">
        <div class="meter-head">Distance × Price = Estimate</div>
        <div class="meter-row">
          <div class="meter-cell"><span>Distance</span><b id="meterKm">${state.distanceKm.toFixed(1)} km</b></div>
          <div class="meter-op">×</div>
          <div class="meter-cell"><span>Price</span><b id="meterRate">₹${state.rate.toFixed(1)}/km</b></div>
          <div class="meter-op">=</div>
          <div class="meter-cell meter-total"><span>Estimate</span><b id="est">${money(fare(state.distanceKm, state.rate))}</b></div>
        </div>
      </div>

      <div class="negotiate">
        <div class="negotiate-head">
          <span>Negotiation bar</span>
          <span class="muted">Band ₹${RATE.floor} – ₹${RATE.ceiling}</span>
        </div>
        <div class="adj" style="margin:6px 0 10px">
          <button id="dn" aria-label="Decrease">−</button>
          <div class="amt" id="amt">₹${state.rate.toFixed(1)}<small>/km</small></div>
          <button id="up" aria-label="Increase">+</button>
        </div>
        <div class="rate-bar"><i style="left:${pct}%"></i></div>
        <div class="rate-scale"><span>₹${RATE.floor}</span><span>₹${RATE.ceiling}</span></div>
      </div>

      <div class="others">
        <div class="field">
          <label for="fromIn">From</label>
          <input class="input" id="fromIn" value="${state.from}" aria-label="From" />
        </div>
        <div class="field">
          <label for="toIn">To</label>
          <input class="input" id="toIn" value="${state.to}" aria-label="To" />
        </div>
        <div class="seg" role="tablist" style="margin-bottom:6px" id="modeSeg">
          ${['Auto', 'Shared', 'Cab'].map((m) => `<button class="${m === state.rideMode ? 'on' : ''}" data-mode="${m}">${m}</button>`).join('')}
        </div>
        <p class="muted" style="font-size:12px;margin:6px 0 12px;text-align:center">Distance is a dummy value for the demo. Max ${MAX_ROUNDS} rounds · 60 s per offer · no commission.</p>
        <button class="btn btn-primary btn-block" id="requestRide">Find a driver · QR</button>
      </div>`;
  }

  function negotiationHTML() {
    const pct = ((state.rate - RATE.floor) / (RATE.ceiling - RATE.floor)) * 100;
    const stageLabel = {
      qr: 'QR generated',
      joined: 'Driver joined',
      offered: 'Waiting for driver',
      agreed: 'Agreed'
    }[state.stage] || 'Negotiating';
    return `
      <div class="steps" style="margin-bottom:12px">
        ${['Requested', 'QR', 'Driver joined', 'Offer', 'Agreed'].map((s, i) => {
          const idx = { qr: 1, joined: 2, offered: 3, agreed: 4 }[state.stage] || 0;
          const cls = i < idx ? 'done' : i === idx ? 'on' : '';
          return `<span class="${cls}">${s}</span>`;
        }).join('')}
      </div>
      <h3 style="margin-bottom:4px">${stageLabel}</h3>
      <p class="muted" style="font-size:13px;margin-bottom:12px">Round ${state.round} of ${MAX_ROUNDS}</p>

      ${state.stage === 'qr' ? `
        <div class="card" style="text-align:center;margin-bottom:12px">
          <div id="passengerQr" class="qr-real" style="margin:0 auto;width:180px;height:180px"></div>
          <p style="margin-top:10px;font-weight:700">Show this to your driver</p>
          <p class="muted" style="font-size:13px">QR expires in <span class="timer" id="qrT">${fmtTime(state.qrLeft)}</span></p>
          <button class="btn btn-ghost btn-sm" id="simJoin" style="margin-top:10px">Simulate driver scan</button>
        </div>` : ''}

      ${state.stage !== 'qr' && state.stage !== 'agreed' ? `
        <div class="card offer-box" style="margin-bottom:12px">
          <div class="muted" style="font-size:13px;font-weight:700">Current offer</div>
          <div class="amt" id="amt">₹${state.rate.toFixed(1)}<small>/km</small></div>
          <div class="rate-bar" style="margin:12px 4px 4px"><i style="left:${pct}%"></i></div>
          <div class="rate-scale"><span>₹${RATE.floor}</span><span>₹${RATE.ceiling}</span></div>
          <div class="adj">
            <button id="dn" aria-label="Decrease">−</button>
            <button id="up" aria-label="Increase">+</button>
          </div>
          <p class="muted" style="font-size:13px;margin-top:10px">Offer expires in <span class="timer" id="offT">${fmtTime(state.offerLeft)}</span></p>
        </div>
        <div class="grid" style="gap:8px">
          <button class="btn btn-primary btn-block" id="sendOffer">${state.stage === 'joined' ? 'Send offer' : 'Counter-offer'}</button>
          <button class="btn btn-ghost btn-block" id="driverAccept">Simulate driver accepts</button>
          <button class="btn btn-ghost btn-block" id="cancel" style="color:var(--danger)">Cancel ride</button>
        </div>
        <div class="chat" style="margin-top:12px">
          <div class="bubble them">Driver: Ok sir, ₹13 per km possible?</div>
          <div class="bubble me">Passenger: Let's do ₹${state.rate.toFixed(1)} per km.</div>
        </div>` : ''}

      ${state.stage === 'agreed' ? `
        <div class="card offer-box" style="margin-bottom:12px">
          <div style="font-size:42px">✅</div>
          <h3 style="margin-top:6px">Rate agreed</h3>
          <div class="amt" style="margin-top:6px">₹${state.rate.toFixed(1)}<small>/km</small></div>
          <p class="muted" style="font-size:13px">Estimated fare ${money(fare(state.distanceKm, state.rate))} · no further rate changes</p>
        </div>
        <a class="btn btn-primary btn-block" href="#/ride">Start trip</a>` : ''}
    `;
  }

  function drawPassengerQr() {
    const box = $('#passengerQr');
    if (!box || typeof QRCode === 'undefined') return;
    box.innerHTML = '';
    const token = `metrepi:${state.from}|${state.to}|${state.rate.toFixed(1)}|${Date.now().toString(36)}`;
    new QRCode(box, { text: token, width: 180, height: 180, colorDark: '#0f1b19', colorLight: '#ffffff', correctLevel: QRCode.CorrectLevel.M });
  }

  let scanner = null;
  function initLeafletMap() {
    const el = $('#map');
    if (!el || typeof L === 'undefined') return;
    if (leafletMap) { leafletMap.remove(); leafletMap = null; }
    leafletMap = L.map(el, { zoomControl: false }).setView(GUNTUR, 14);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap contributors'
    }).addTo(leafletMap);
    L.control.zoom({ position: 'bottomright' }).addTo(leafletMap);
    L.marker(GUNTUR).addTo(leafletMap).bindPopup('You · Kothapet');
    L.marker(AU_COLLEGE).addTo(leafletMap).bindPopup('AU Engineering College');
    L.polyline([GUNTUR, AU_COLLEGE], { color: '#0f6b5c', weight: 5, dashArray: '2 10', lineCap: 'round' }).addTo(leafletMap);
    leafletMap.fitBounds([GUNTUR, AU_COLLEGE], { padding: [60, 60] });
    setTimeout(() => leafletMap && leafletMap.invalidateSize(), 150);
  }

  let leafletMap = null;
  const GUNTUR = [16.3067, 80.4365];
  const AU_COLLEGE = [16.4836, 80.5050];

  function startCameraScanner() {
    const el = $('#scanner');
    if (!el || typeof Html5Qrcode === 'undefined') return;
    stopCameraScanner();
    el.innerHTML = '<div id="reader" class="reader"></div><div class="scanner-cap">Align the passenger\'s QR inside the frame</div>';
    scanner = new Html5Qrcode('reader');
    scanner.start({ facingMode: 'environment' }, { fps: 10, qrbox: 220 },
      (text) => { stopCameraScanner(); state.stage = 'joined'; go(); toast('QR scanned. Request loaded.'); },
      () => {})
      .catch(() => toast('Camera unavailable. Use Simulate scan.'));
  }
  function stopCameraScanner() {
    if (scanner) { scanner.stop().catch(() => {}).finally(() => { try { scanner.clear(); } catch (e) {} }); scanner = null; }
  }

  function renderScan() {
    const joined = state.stage !== 'idle';
    return `
      <div class="page-head">
        <div><h1>Scan QR</h1><p>Drivers scan the passenger's one-time QR to join the ride.</p></div>
        <span class="pill">Driver mode</span>
      </div>
      <div class="two">
        <section class="card">
          <div class="scanner" id="scanner">
            <div class="frame"><div class="laser"></div></div>
            <div class="scanner-cap">Align the passenger's QR inside the frame</div>
          </div>
          <div class="grid" style="margin-top:14px;grid-template-columns:1fr 1fr">
            <button class="btn btn-primary" id="simScan">Simulate scan</button>
            <button class="btn btn-ghost" id="torch">🔦 Torch</button>
          </div>
        </section>
        <section class="card">
          <h3 style="margin-bottom:10px">Ride request</h3>
          ${joined ? `
            <div class="fare-line"><span>Drop</span><b>AU Engineering College</b></div>
            <div class="fare-line"><span>Road distance</span><b>${state.distanceKm} km</b></div>
            <div class="fare-line"><span>Passenger offer</span><b>₹${state.rate.toFixed(1)}/km</b></div>
            <div class="fare-line"><span>Estimated fare</span><b>${money(fare(state.distanceKm, state.rate))}</b></div>
            <div class="grid" style="grid-template-columns:1fr 1fr;margin-top:14px;gap:8px">
              <button class="btn btn-ghost" id="counter">Counter ₹${(state.rate + 1).toFixed(1)}</button>
              <button class="btn btn-primary" id="accept">Accept</button>
            </div>
            <p class="muted" style="font-size:12px;margin-top:10px">Round ${state.round} of ${MAX_ROUNDS}. No further changes after agreement.</p>
          ` : `
            <p class="muted">No request scanned yet. Scan a passenger's QR code to see the drop location, distance and offered rate.</p>
          `}
        </section>
      </div>`;
  }

  function renderRide() {
    const onTrip = state.stage === 'agreed' && state.tripStart;
    const rideState = onTrip ? 'trip' : state.stage === 'agreed' ? 'arriving' : 'none';
    const distanceDone = (state.distanceKm * Math.min(state.tripSecs / 600, 1)).toFixed(2);
    return `
      <div class="page-head">
        <div><h1>Ride</h1><p>Live trip, driver details and your history.</p></div>
        ${onTrip ? '<span class="chip chip-live"><i></i> Live</span>' : ''}
      </div>
      <div class="dash-grid">
        <div class="grid">
          ${rideState === 'none' ? `
            <section class="card" style="text-align:center;padding:30px 20px">
              <div style="font-size:48px">🛺</div>
              <h3 style="margin-top:8px">No active ride</h3>
              <p class="muted" style="margin:6px 0 14px">Book a ride on the map and agree a rate to start.</p>
              <a class="btn btn-primary" href="#/map">Go to map</a>
            </section>` : ''}

          ${rideState === 'arriving' ? `
            <section class="card">
              <div class="driver">
                <div class="pic">🧔</div>
                <div style="flex:1"><div style="font-weight:800">Ravi Kumar</div><div class="muted" style="font-size:13px">Auto · 4.8 ★ · 1,240 trips</div></div>
                <span class="plate">AP 07 AX 4821</span>
              </div>
              <div class="fare-line" style="margin-top:12px"><span>Arriving in</span><b>3 min</b></div>
              <div class="fare-line"><span>Agreed rate</span><b>₹${state.rate.toFixed(1)}/km</b></div>
              <div class="grid" style="grid-template-columns:1fr 1fr;margin-top:12px;gap:8px">
                <button class="btn btn-ghost" id="callDriver">📞 Masked call</button>
                <button class="btn btn-primary" id="startTrip">Start trip</button>
              </div>
            </section>` : ''}

          ${rideState === 'trip' ? `
            <section class="card trip-hero">
              <div class="t">Trip to AU Engineering College · started ${new Date(state.tripStart).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</div>
              <div class="big-timer" id="tripClock">${fmtTime(state.tripSecs)}</div>
              <div class="t">Elapsed time</div>
              <div class="metrics">
                <div><b id="tripKm">${distanceDone} km</b><span>Distance</span></div>
                <div><b>₹${state.rate.toFixed(1)}</b><span>Per km</span></div>
                <div><b id="tripFare">${money(fare(Number(distanceDone), state.rate))}</b><span>Running fare</span></div>
              </div>
              <div class="grid" style="grid-template-columns:1fr 1fr;gap:8px">
                <button class="btn btn-ghost" id="pauseTrip">⏸ Pause</button>
                <button class="btn btn-primary" id="endTrip">✓ End trip</button>
              </div>
            </section>
            <section class="card sos">
              <div class="driver">
                <div style="font-size:26px">🆘</div>
                <div style="flex:1"><b>Emergency</b><div class="muted" style="font-size:13px">Calls 112 and notifies your contact</div></div>
              </div>
              <button class="btn btn-danger" id="sosBtn" style="margin-top:12px;width:100%">Hold for SOS</button>
            </section>` : ''}

          <section class="card">
            <h3 style="margin-bottom:10px">Trip history</h3>
            <div class="list">
              ${state.rides.map((r) => `
                <div class="row link" data-ride="${r.to}">
                  <div class="ico">🛺</div>
                  <div><div class="t">${r.to}</div><div class="s">${r.date} · ${r.km} km · ₹${r.rate}/km</div></div>
                  <div class="end">₹${r.fare}</div>
                </div>`).join('')}
            </div>
          </section>
        </div>

        <div class="grid">
          <section class="card">
            <h3 style="margin-bottom:10px">Fare breakdown</h3>
            <div class="fare-line"><span>Distance × rate</span><span>${state.distanceKm.toFixed(1)} km × ₹${state.rate.toFixed(1)}</span></div>
            <div class="fare-line"><b>Total</b><span class="fare-total">${money(fare(state.distanceKm, state.rate))}</span></div>
            <p class="muted" style="font-size:12px;margin-top:10px">Pay driver directly: cash or UPI. MetrePi takes no commission.</p>
            <div class="grid" style="grid-template-columns:1fr 1fr;gap:8px;margin-top:12px">
              <button class="btn btn-ghost" id="cash">💵 Cash</button>
              <button class="btn btn-ghost" id="upi">📲 UPI</button>
            </div>
          </section>
          <section class="card">
            <h3 style="margin-bottom:10px">Rate your driver</h3>
            <div class="seg" id="stars">${[1, 2, 3, 4, 5].map((n) => `<button data-star="${n}">★</button>`).join('')}</div>
            <button class="btn btn-ghost btn-block" id="report" style="margin-top:12px">Raise a dispute</button>
          </section>
        </div>
      </div>`;
  }

  function renderProfile() {
    return `
      <div class="page-head">
        <div><h1>Profile</h1><p>Your details are masked to drivers.</p></div>
        <button class="btn btn-ghost btn-sm" id="editProfile">Edit</button>
      </div>
      <div class="two">
        <section class="card">
          <div class="profile-head">
            <div class="big-av">SA</div>
            <div>
              <h2 style="font-size:20px">Surya Teja</h2>
              <div class="muted" style="font-size:14px">+91 •••• ••42</div>
              <div class="verified">✔ Phone verified · Passenger</div>
            </div>
          </div>
          <div class="fare-line" style="margin-top:14px"><span>Emergency contact</span><b>Mom · •••• 1190</b></div>
          <div class="fare-line"><span>Home area</span><b>Kothapet, Guntur</b></div>
          <div class="fare-line"><span>Preferred rate</span><b>₹13.0 / km</b></div>
          <div class="fare-line"><span>Member since</span><b>Mar 2026</b></div>
        </section>
        <section class="card">
          <h3 style="margin-bottom:10px">Stats</h3>
          <div class="stats">
            <div class="stat" style="box-shadow:none"><div class="k">Trips</div><div class="v">14</div></div>
            <div class="stat" style="box-shadow:none"><div class="k">Rating</div><div class="v">4.9 ★</div></div>
            <div class="stat" style="box-shadow:none"><div class="k">Saved vs meter</div><div class="v">₹ 212</div></div>
            <div class="stat" style="box-shadow:none"><div class="k">Disputes</div><div class="v">0</div></div>
          </div>
        </section>
      </div>
      <h3 class="group-title" style="margin-top:18px">Driver view preview</h3>
      <section class="card">
        <div class="driver">
          <div class="pic">🧔</div>
          <div style="flex:1"><div style="font-weight:800">Ravi Kumar</div><div class="muted" style="font-size:13px">Driver · 4.8 ★ · UPI ravi•••@upi</div></div>
          <span class="pill">KYC verified</span>
        </div>
        <div class="kyc" style="margin-top:14px">
          <div class="row"><div class="ico">🪪</div><div><div class="t">Driving licence</div><div class="s">Verified</div></div><div class="end">✔</div></div>
          <div class="row"><div class="ico">🚘</div><div><div class="t">Vehicle registration</div><div class="s">AP 07 AX 4821 · Auto</div></div><div class="end">✔</div></div>
          <div class="row"><div class="ico">🤳</div><div><div class="t">Phone & UPI ID</div><div class="s">Needed for payouts</div></div><div class="end">✔</div></div>
        </div>
      </section>`;
  }

  function renderSettings() {
    const s = state.settings;
    const tg = (key, label, sub) => `
      <div class="row">
        <div><div class="t">${label}</div><div class="s">${sub}</div></div>
        <label class="switch" style="margin-left:auto"><input type="checkbox" data-set="${key}" ${s[key] ? 'checked' : ''}><span></span></label>
      </div>`;
    return `
      <div class="page-head">
        <div><h1>Settings</h1><p>Preferences, safety and legal.</p></div>
      </div>
      <div class="two">
        <div>
          <div class="group-title">Ride preferences</div>
          <div class="list">
            <div class="row">
              <div><div class="t">Default ride type</div><div class="s">Used when booking</div></div>
              <div class="seg" style="margin-left:auto">
                ${['Auto', 'Shared', 'Cab'].map((m) => `<button data-mode-set="${m}" class="${m === state.rideMode ? 'on' : ''}">${m}</button>`).join('')}
              </div>
            </div>
            <div class="row" style="flex-direction:column;align-items:stretch">
              <div style="display:flex;justify-content:space-between"><div><div class="t">Default per-km offer</div><div class="s">Floor ₹${RATE.floor} · Ceiling ₹${RATE.ceiling}</div></div><b id="defRate">₹${state.rate.toFixed(1)}</b></div>
              <input class="range" type="range" min="${RATE.floor}" max="${RATE.ceiling}" step="0.5" value="${state.rate}" id="defRange" aria-label="Default per-km offer" />
            </div>
            ${tg('night', 'Night surcharge', 'Optional, set per city')}
          </div>

          <div class="group-title">Safety</div>
          <div class="list">
            ${tg('sos', 'SOS button', 'Calls 112 and notifies your contact')}
            ${tg('shareTrip', 'Share trip by default', 'Send a live link to family')}
            <div class="row"><div><div class="t">Emergency contact</div><div class="s">Mom · •••• 1190</div></div><button class="btn btn-ghost btn-sm" id="editContact" style="margin-left:auto">Change</button></div>
          </div>
        </div>

        <div>
          <div class="group-title">App</div>
          <div class="list">
            ${tg('notify', 'Notifications', 'Offer and trip updates')}
            <div class="row">
              <div><div class="t">Language</div><div class="s">${s.locale}</div></div>
              <select class="input" data-set-select="locale" style="margin-left:auto;width:auto">
                ${['English', 'Telugu', 'Hindi'].map((l) => `<option ${l === s.locale ? 'selected' : ''}>${l}</option>`).join('')}
              </select>
            </div>
            ${tg('dark', 'Dark mode', 'Preview only in this prototype')}
          </div>

          <div class="group-title">Legal & about</div>
          <div class="list">
            <a class="row link" href="#/settings" data-legal="terms"><div class="ico">📄</div><div class="t">Terms of service</div><div class="end">›</div></a>
            <a class="row link" href="#/settings" data-legal="privacy"><div class="ico">🔒</div><div class="t">Privacy policy</div><div class="end">›</div></a>
            <a class="row link" href="https://github.com/suryasticsai/MetrePi" target="_blank" rel="noopener"><div class="ico">💻</div><div class="t">Source on GitHub</div><div class="end">↗</div></a>
            <div class="row"><div class="ico">ℹ️</div><div><div class="t">Version</div><div class="s">0.1.0 · design prototype</div></div></div>
          </div>
          <button class="btn btn-danger btn-block" id="signout" style="margin-top:18px">Sign out</button>
        </div>
      </div>`;
  }

  /* ---------- Behaviour ---------- */

  let timers = [];
  function clearTimers() { timers.forEach(clearInterval); timers = []; }

  function bind(route) {
    clearTimers();
    const on = (id, fn) => { const el = document.getElementById(id); if (el) el.addEventListener('click', fn); };

    if (route === 'map') {
      setTimeout(initLeafletMap, 0);
      const rerender = () => { const sheet = $('#sheet'); if (sheet) sheet.innerHTML = state.stage === 'idle' ? bookHTML() : negotiationHTML(); bindSheet(); };
      function bindSheet() {
        const fromIn = $('#fromIn'), toIn = $('#toIn');
        if (fromIn) fromIn.addEventListener('change', () => { state.from = fromIn.value.trim() || state.from; rerender(); });
        if (toIn) toIn.addEventListener('change', () => { state.to = toIn.value.trim() || state.to; state.distanceKm = roadKm(state.to); rerender(); });
        on('dn', () => { adjust(-RATE.step); rerender(); });
        on('up', () => { adjust(RATE.step); rerender(); });
        on('requestRide', () => { state.stage = 'qr'; state.qrLeft = QR_SECS; state.round = 1; startQrTimer(rerender); rerender(); drawPassengerQr(); toast('QR ready. Show it to the driver.'); });
        on('simJoin', () => { state.stage = 'joined'; state.offerLeft = OFFER_SECS; rerender(); toast('Driver joined. Send your offer.'); startOfferTimer(rerender); });
        on('sendOffer', () => {
          if (state.round >= MAX_ROUNDS) { toast('Maximum 3 rounds reached. Accept or cancel.'); return; }
          state.round++; state.stage = 'offered'; state.offerLeft = OFFER_SECS;
          startOfferTimer(rerender); rerender(); toast(`Offer sent: ₹${state.rate.toFixed(1)}/km (round ${state.round})`);
        });
        on('driverAccept', () => { state.stage = 'agreed'; clearTimers(); rerender(); toast('Rate agreed. No further changes.'); });
        on('cancel', () => { state.stage = 'idle'; state.round = 1; clearTimers(); rerender(); toast('Ride cancelled.'); });
      }
      function adjust(d) {
        const next = Math.min(RATE.ceiling, Math.max(RATE.floor, +(state.rate + d).toFixed(1)));
        if (next === state.rate && d !== 0) toast(`Rate band is ₹${RATE.floor} – ₹${RATE.ceiling} per km`);
        state.rate = next;
      }
      document.querySelectorAll('#modeSeg button').forEach((b) => b.addEventListener('click', () => { state.rideMode = b.dataset.mode; go(); }));
      on('locate', () => toast('Location refreshed'));
      bindSheet();
      if (state.stage === 'qr') startQrTimer(rerender);
      if (state.stage === 'offered' || state.stage === 'joined') startOfferTimer(rerender);
    }

    if (route === 'scan') {
      setTimeout(startCameraScanner, 0);
      on('simScan', () => { if (state.stage === 'idle') state.stage = 'joined'; go(); toast('QR scanned. Request loaded.'); });
      on('torch', () => toast('Torch toggled (needs camera on device)'));
      on('counter', () => { state.rate = Math.min(RATE.ceiling, +(state.rate + 1).toFixed(1)); state.round = Math.min(MAX_ROUNDS, state.round + 1); state.stage = 'offered'; go(); toast('Counter-offer sent'); });
      on('accept', () => { state.stage = 'agreed'; go(); toast('Accepted. Rate locked.'); });
    }

    if (route === 'ride') {
      on('startTrip', () => { state.tripStart = Date.now(); state.tripSecs = 0; go(); });
      on('pauseTrip', () => { clearTimers(); toast('Trip paused'); });
      on('endTrip', () => { clearTimers(); toast(`Trip ended · final fare ${money(fare(state.distanceKm, state.rate))}`); state.tripStart = null; state.stage = 'idle'; go(); });
      on('sosBtn', () => toast('SOS sent to emergency contact (demo)'));
      on('callDriver', () => toast('Masked call connecting…'));
      on('cash', () => toast('Marked as paid in cash'));
      on('upi', () => toast('Opening UPI deep link (demo)'));
      on('report', () => toast('Dispute form (demo)'));
      document.querySelectorAll('[data-star]').forEach((b) => b.addEventListener('click', () => toast(`Thanks! Rated ${b.dataset.star} ★`)));
      if (state.tripStart) {
        const t = setInterval(() => {
          state.tripSecs = Math.floor((Date.now() - state.tripStart) / 1000);
          const c = $('#tripClock'); if (c) c.textContent = fmtTime(state.tripSecs);
          const km = (state.distanceKm * Math.min(state.tripSecs / 600, 1)).toFixed(2);
          const k = $('#tripKm'); if (k) k.textContent = `${km} km`;
          const f = $('#tripFare'); if (f) f.textContent = `${money(fare(Number(km), state.rate))}`;
        }, 1000);
        timers.push(t);
      }
    }

    if (route === 'profile') {
      on('editProfile', () => toast('Profile editing coming in Phase 0'));
    }

    if (route === 'settings') {
      document.querySelectorAll('[data-set]').forEach((i) => i.addEventListener('change', () => { state.settings[i.dataset.set] = i.checked; toast('Saved'); }));
      document.querySelectorAll('[data-set-select]').forEach((i) => i.addEventListener('change', () => { state.settings[i.dataset.setSelect] = i.value; go(); toast(`Language: ${i.value}`); }));
      document.querySelectorAll('[data-mode-set]').forEach((b) => b.addEventListener('click', () => { state.rideMode = b.dataset.modeSet; go(); }));
      const r = $('#defRange');
      if (r) r.addEventListener('input', () => { state.rate = +r.value; $('#defRate').textContent = `₹${state.rate.toFixed(1)}`; });
      on('editContact', () => toast('Contact editing (demo)'));
      on('signout', () => toast('Signed out (demo)'));
    }
  }

  function startQrTimer(rerender) {
    const t = setInterval(() => {
      state.qrLeft--;
      const el = $('#qrT');
      if (el) el.textContent = fmtTime(Math.max(0, state.qrLeft));
      if (state.qrLeft <= 0) { clearInterval(t); state.stage = 'idle'; rerender(); toast('QR expired. Request again.'); }
    }, 1000);
    timers.push(t);
  }

  function startOfferTimer(rerender) {
    const t = setInterval(() => {
      state.offerLeft--;
      const el = $('#offT');
      if (el) el.textContent = fmtTime(Math.max(0, state.offerLeft));
      if (state.offerLeft <= 0) { clearInterval(t); state.stage = 'idle'; state.round = 1; rerender(); toast('Offer timed out. Start again.'); }
    }, 1000);
    timers.push(t);
  }

  window.addEventListener('hashchange', () => { clearTimers(); stopCameraScanner(); go(); });
  if (!location.hash) location.hash = '#/home';
  go();
})();
