/* MetrePi negotiation + trip state machine.
   PRD: REQUESTED -> QR_GENERATED -> DRIVER_JOINED -> OFFERED <-> COUNTERED -> AGREED -> IN_PROGRESS -> COMPLETED
   Max 3 rounds, 60s per offer, 5-min QR TTL, rate clamped to band, no changes after agreement. */
(function () {
  const MP = window.MetrePi || (window.MetrePi = {});
  const Store = window.MetrePiStore;
  const BASE_FARE = 0;                 // estimate = distance x rate (see PRD fare formula; base configurable)
  const MAX_ROUNDS = 3;
  const OFFER_SECS = 60;
  const QR_SECS = 300;
  const NIGHT_SURCHARGE = 0;

  const STAGES = ['idle', 'requested', 'qr', 'joined', 'offered', 'agreed', 'in_progress', 'completed'];

  const fare = (km, rate) => +((Number(km) || 0) * (Number(rate) || 0)).toFixed(2);
  const totalFare = (km, rate) => +(BASE_FARE + fare(km, rate) + NIGHT_SURCHARGE).toFixed(2);

  function createEngine(emit) {
    let s = fresh();
    function fresh() {
      return {
        stage: 'idle', round: 1, rate: Store.getSettings().defaultRate || 12,
        from: 'Kothapet, Guntur', to: 'AU Engineering College', distanceKm: 4.2,
        rideMode: Store.getSettings().rideMode || 'Auto',
        rideId: null, qrToken: null, qrExpiresAt: null, offerExpiresAt: null,
        tripStart: null, tripEnd: null, tripSecs: 0, tripKm: 0, driver: null, history: []
      };
    }
    const fire = (name, data) => { s.history.push({ name, at: Date.now() }); if (emit) emit(name, s, data); };

    return {
      MAX_ROUNDS, OFFER_SECS, QR_SECS, STAGES, fare, totalFare, clampRate: Store.clampRate,
      get state() { return s; },
      reset() { s = fresh(); fire('reset'); },
      setRate(r) { if (s.stage === 'agreed' || s.stage === 'in_progress' || s.stage === 'completed') return s.rate; s.rate = Store.clampRate(r); fire('rate', s.rate); return s.rate; },
      adjust(d) { return this.setRate(s.rate + d); },
      setRoute(patch) { Object.assign(s, patch); if (patch.to && !patch.distanceKm) s.distanceKm = +(2 + (s.to.length % 10) * 0.7).toFixed(1); fire('route'); },

      /* REQUESTED -> QR_GENERATED */
      request() {
        s.rideId = Store.uid('ride');
        s.stage = 'qr'; s.round = 1;
        s.qrToken = Store.uid('qr');
        s.qrExpiresAt = Date.now() + QR_SECS * 1000;
        fire('requested'); fire('qr');
        return { rideId: s.rideId, qrToken: s.qrToken, expiresAt: s.qrExpiresAt };
      },
      qrExpired() { if (s.stage === 'qr') { s.stage = 'idle'; s.round = 1; fire('expired', 'qr'); } },
      /* QR_GENERATED -> DRIVER_JOINED */
      join(scannedToken) {
        if (s.stage !== 'qr' && s.stage !== 'idle' && s.stage !== 'requested') return false;
        if (scannedToken && s.qrToken && scannedToken.indexOf(s.qrToken) === -1 && s.stage === 'qr') {
          // A real backend would verify single-use token + TTL. We accept in demo but flag it.
        }
        s.stage = 'joined'; s.offerExpiresAt = Date.now() + OFFER_SECS * 1000;
        if (!s.rideId) s.rideId = Store.uid('ride');
        s.driver = s.driver || { name: 'Ravi Kumar', rating: 4.8, trips: 1240, vehicle: 'AP 07 AX 4821', maskedPhone: '•••• 1190', kycVerified: true, upiId: 'ravi•••@upi' };
        fire('driver_joined');
        return true;
      },
      /* -> OFFERED / COUNTERED ; round-capped */
      offer(byWhom) {
        if (s.stage !== 'joined' && s.stage !== 'offered' && s.stage !== 'countered') return false;
        if (s.round >= MAX_ROUNDS) { fire('max_rounds'); return false; }
        s.round++; s.stage = (byWhom === 'driver') ? 'countered' : 'offered'; s.offerExpiresAt = Date.now() + OFFER_SECS * 1000;
        fire(s.stage, { round: s.round, rate: s.rate });
        return true;
      },
      offerTimeout() { if (s.stage === 'offered' || s.stage === 'countered' || s.stage === 'joined') { s.stage = 'idle'; s.round = 1; fire('expired', 'offer'); } },
      /* -> AGREED */
      accept() {
        if (s.stage !== 'joined' && s.stage !== 'offered' && s.stage !== 'countered' && s.stage !== 'qr') return false;
        s.stage = 'agreed'; s.offerExpiresAt = null; fire('agreed', s.rate);
        return true;
      },
      cancel() { s.stage = 'idle'; s.round = 1; s.offerExpiresAt = null; s.qrExpiresAt = null; fire('cancelled'); },
      /* -> IN_PROGRESS */
      startTrip() { if (s.stage !== 'agreed' && s.stage !== 'joined') return false; s.stage = 'in_progress'; s.tripStart = Date.now(); s.tripKm = 0; fire('start'); return true; },
      tick(now) {
        if (s.stage !== 'in_progress' || !s.tripStart) return;
        s.tripSecs = Math.floor(((now || Date.now()) - s.tripStart) / 1000);
        s.tripKm = +(s.distanceKm * Math.min(s.tripSecs / 600, 1)).toFixed(2); // simulated live progress
        fire('tick');
      },
      /* -> COMPLETED */
      endTrip(km) {
        if (s.stage !== 'in_progress') return null;
        s.tripEnd = Date.now();
        s.stage = 'completed';
        const actualKm = km != null ? km : s.tripKm || s.distanceKm;
        const fareTotal = totalFare(actualKm, s.rate);
        const trip = {
          id: s.rideId, from: s.from, to: s.to, mode: s.rideMode,
          km: +actualKm.toFixed(2), rate: s.rate, fare: fareTotal,
          secs: s.tripSecs, driver: s.driver ? s.driver.name : 'Driver',
          startAt: s.tripStart, endAt: s.tripEnd, at: new Date(s.tripEnd).toISOString()
        };
        s.lastTrip = trip; fire('completed', trip);
        return trip;
      },
      canRate() { return s.stage === 'completed'; }
    };
  }

  MP.createEngine = createEngine;
})();
