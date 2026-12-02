/**
 * MetrePi — Google Apps Script backend (code.gs)
 * Web App + Google Sheets data store. No commission. No payment custody.
 *
 * DEPLOY
 *  1. Create a Google Sheet. In the Sheet: Extensions -> Apps Script.
 *  2. Replace Code.gs contents with this file.
 *  3. Run setupSheets() once to create tabs + headers.
 *  4. Deploy -> New deployment -> type "Web app".
 *     - Execute as: Me
 *     - Who has access: Anyone   (so your GitHub Pages app can call it)
 *  5. Copy the Web app URL. In MetrePi: Settings -> Backend URL -> paste. Save.
 *
 * ACTIONS (query param ?action=..., JSON body for POST; Content-Type text/plain to avoid CORS preflight):
 *  ping                                  -> { ok:true, now }
 *  getConfig                             -> fare floor/ceiling, max rounds, offer/qr TTL
 *  appendEvent  {kind, ...}              -> append to Events
 *  saveProfile  {...profile}             -> upsert Profiles by id
 *  listProfiles                          -> all profiles
 *  getProfile   (params.userId)          -> one profile
 *  appendRide   {...ride}                -> append to Rides
 *  listRides    (params.userId)          -> rides for user (or all)
 *  saveOffer    {...offer}               -> append to Offers
 *  listOffers   (params.rideId)          -> offers for ride
 *  saveTrip     {...trip}                -> append to Trips
 *  listTrips    (params.userId)          -> trips
 *  saveLocation {tripId,lat,lng,ts,...}  -> append to LocationPings
 *  saveSos      {tripId, ...}            -> append to SOS
 *  saveDispute  {tripId, reason, ...}    -> append to Disputes
 *  rideStats    (params.userId)          -> {count,totalKm,totalSpent,avgRate}
 *  upiLink      (params)                 -> { upi } deep link string
 *  healthSheet  (params.tab)             -> { tab, rows, cols }
 */

var TABS = {
  Events:        ['at', 'kind', 'userId', 'rideId', 'tripId', 'data'],
  Profiles:      ['id', 'name', 'phone', 'role', 'rolePassenger', 'roleDriver', 'phoneVerified',
                  'kycStatus', 'emergencyContact', 'emergencyPhone', 'upiId', 'homeArea', 'preferredRate', 'memberSince', 'updatedAt'],
  Rides:         ['id', 'userId', 'at', 'from', 'to', 'mode', 'km', 'rate', 'fare', 'secs', 'driver', 'status', 'pickup', 'drop', 'distanceM', 'qrToken', 'qrExpiresAt'],
  Offers:        ['id', 'rideId', 'actor', 'perKmRate', 'round', 'createdAt', 'expiresAt', 'status'],
  Trips:         ['id', 'rideId', 'driverId', 'passengerId', 'agreedRate', 'startAt', 'endAt', 'actualDistanceM', 'finalFare', 'status'],
  LocationPings: ['tripId', 'driverId', 'lat', 'lng', 'ts'],
  SOS:           ['at', 'tripId', 'userId', 'note', 'lat', 'lng'],
  Disputes:      ['id', 'at', 'tripId', 'raisedBy', 'reason', 'status']
};

var CONFIG = { rateFloor: 8, rateCeiling: 25, maxRounds: 3, offerSecs: 60, qrSecs: 300, baseFare: 0, nightSurcharge: 0, currency: 'INR', zeroCommission: true };

function setupSheets() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  Object.keys(TABS).forEach(function (name) {
    var sh = ss.getSheetByName(name) || ss.insertSheet(name);
    var headers = TABS[name];
    if (sh.getLastRow() === 0) {
      sh.appendRow(headers);
    } else {
      // ensure headers present in row 1
      var existing = sh.getRange(1, 1, 1, Math.max(sh.getLastColumn(), headers.length)).getValues()[0];
      var ok = headers.every(function (h, i) { return String(existing[i] || '') === h; });
      if (!ok && sh.getLastRow() <= 1) { sh.getRange(1, 1, 1, headers.length).setValues([headers]); }
    }
    sh.setFrozenRows(1);
  });
  return { ok: true, tabs: Object.keys(TABS) };
}

function sheetFor(name) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(name);
  if (!sh) { sh = ss.insertSheet(name); sh.appendRow(TABS[name] || []); sh.setFrozenRows(1); }
  return sh;
}

function appendTo(name, obj) {
  var sh = sheetFor(name);
  var headers = TABS[name] || Object.keys(obj);
  var row = headers.map(function (h) { var v = obj[h]; if (v == null) return ''; if (typeof v === 'object') return JSON.stringify(v); return v; });
  sh.appendRow(row);
  return true;
}

function readTab(name) {
  var sh = sheetFor(name);
  var vals = sh.getDataRange().getValues();
  if (vals.length < 2) return [];
  var headers = vals[0].map(function (h) { return String(h); });
  return vals.slice(1).map(function (r) {
    var o = {}; headers.forEach(function (h, i) { o[h] = r[i]; }); return o;
  });
}

function nowIso() { return new Date().toISOString(); }

function jsonOut(obj) { return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON); }

/* ---------------- HTTP ---------------- */
function doGet(e) {
  var p = (e && e.parameter) || {};
  var action = p.action || 'ping';
  var payload = p.payload ? safeParse(p.payload) : {};
  return handle(action, payload, p);
}
function doPost(e) {
  var p = {};
  var payload = {};
  try {
    if (e && e.parameter) p = e.parameter;
    if (e && e.postData && e.postData.contents) payload = safeParse(e.postData.contents) || {};
    if (!p.action && payload.action) p.action = payload.action;
  } catch (err) {}
  var action = p.action || payload.action || 'appendEvent';
  return handle(action, payload, p);
}

function safeParse(s) { try { return JSON.parse(s); } catch (e) { return {}; } }

function handle(action, payload, params) {
  try {
    var data = route(action, payload || {}, params || {});
    return jsonOut({ ok: true, data: data });
  } catch (err) {
    return jsonOut({ ok: false, error: String(err && err.message ? err.message : err) });
  }
}

function route(action, payload, params) {
  switch (action) {
    case 'ping': return { now: nowIso(), app: 'MetrePi' };
    case 'getConfig': return CONFIG;
    case 'healthSheet': return { tab: params.tab || 'Events', rows: sheetFor(params.tab || 'Events').getLastRow(), cols: sheetFor(params.tab || 'Events').getLastColumn() };

    case 'appendEvent':
      appendTo('Events', { at: nowIso(), kind: payload.kind || 'event', userId: payload.userId || '', rideId: payload.rideId || '', tripId: payload.tripId || '', data: payload.data || payload });
      return { ok: true };

    case 'saveProfile': {
      var id = payload.id || params.userId || ('u_' + Utilities.getUuid());
      var existing = readTab('Profiles').filter(function (r) { return String(r.id) === String(id); })[0] || {};
      var merged = {}; Object.keys(existing).forEach(function (k) { merged[k] = existing[k]; });
      Object.keys(payload).forEach(function (k) { merged[k] = payload[k]; });
      merged.id = id; merged.updatedAt = nowIso();
      // upsert: rewrite whole Profiles tab for simplicity at this scale
      var sh = sheetFor('Profiles'); var headers = TABS.Profiles;
      var rows = readTab('Profiles').filter(function (r) { return String(r.id) !== String(id); });
      rows.push(merged);
      sh.clearContents();
      sh.appendRow(headers);
      rows.forEach(function (r) { sh.appendRow(headers.map(function (h) { var v = r[h]; return v == null ? '' : (typeof v === 'object' ? JSON.stringify(v) : v); })); });
      sh.setFrozenRows(1);
      return merged;
    }
    case 'listProfiles': return readTab('Profiles');
    case 'getProfile': return readTab('Profiles').filter(function (r) { return String(r.id) === String(params.userId || payload.userId || ''); })[0] || null;

    case 'appendRide':
      var rid = payload.id || ('ride_' + Utilities.getUuid());
      appendTo('Rides', {
        id: rid, userId: payload.userId || params.userId || '', at: payload.at || nowIso(),
        from: payload.from || '', to: payload.to || '', mode: payload.mode || 'Auto',
        km: payload.km || 0, rate: payload.rate || 0, fare: payload.fare || 0, secs: payload.secs || 0,
        driver: payload.driver || '', status: payload.status || 'COMPLETED',
        pickup: payload.pickup || '', drop: payload.drop || '', distanceM: payload.distanceM || (payload.km * 1000) || 0,
        qrToken: payload.qrToken || '', qrExpiresAt: payload.qrExpiresAt || ''
      });
      return { id: rid, ok: true };
    case 'listRides': {
      var rows = readTab('Rides'); var u = params.userId || payload.userId;
      if (u) rows = rows.filter(function (r) { return String(r.userId) === String(u); });
      return rows;
    }

    case 'saveOffer':
      appendTo('Offers', { id: payload.id || ('offer_' + Utilities.getUuid()), rideId: payload.rideId || '', actor: payload.actor || '', perKmRate: payload.perKmRate || payload.rate || 0, round: payload.round || 1, createdAt: nowIso(), expiresAt: payload.expiresAt || '', status: payload.status || 'OPEN' });
      return { ok: true };
    case 'listOffers': return readTab('Offers').filter(function (r) { return String(r.rideId) === String(params.rideId || payload.rideId || ''); });

    case 'saveTrip':
      appendTo('Trips', { id: payload.id || ('trip_' + Utilities.getUuid()), rideId: payload.rideId || payload.id || '', driverId: payload.driverId || '', passengerId: payload.passengerId || payload.userId || '', agreedRate: payload.agreedRate || payload.rate || 0, startAt: payload.startAt || '', endAt: payload.endAt || nowIso(), actualDistanceM: payload.actualDistanceM || (payload.km * 1000) || 0, finalFare: payload.finalFare || payload.fare || 0, status: payload.status || 'COMPLETED' });
      return { ok: true };
    case 'listTrips': { var t = readTab('Trips'); var tu = params.userId || payload.userId; if (tu) t = t.filter(function (r) { return String(r.passengerId) === String(tu) || String(r.driverId) === String(tu); }); return t; }

    case 'saveLocation': appendTo('LocationPings', { tripId: payload.tripId || '', driverId: payload.driverId || '', lat: payload.lat || 0, lng: payload.lng || 0, ts: payload.ts || nowIso() }); return { ok: true };
    case 'saveSos': appendTo('SOS', { at: nowIso(), tripId: payload.tripId || '', userId: payload.userId || '', note: payload.note || '', lat: payload.lat || '', lng: payload.lng || '' }); return { ok: true };
    case 'saveDispute': appendTo('Disputes', { id: payload.id || ('d_' + Utilities.getUuid()), at: nowIso(), tripId: payload.tripId || '', raisedBy: payload.raisedBy || '', reason: payload.reason || '', status: 'OPEN' }); return { ok: true };

    case 'rideStats': {
      var rs = readTab('Rides'); var su = params.userId || payload.userId; if (su) rs = rs.filter(function (r) { return String(r.userId) === String(su); });
      var totalKm = rs.reduce(function (a, r) { return a + (Number(r.km) || 0); }, 0);
      var totalSpent = rs.reduce(function (a, r) { return a + (Number(r.fare) || 0); }, 0);
      return { count: rs.length, totalKm: +totalKm.toFixed(1), totalSpent: +totalSpent.toFixed(2), avgRate: totalKm > 0 ? +(totalSpent / totalKm).toFixed(1) : 0 };
    }

    case 'upiLink': {
      var payee = params.payee || payload.payee || params.upiId || payload.upiId || '';
      var amt = params.amount || payload.amount || payload.fare || '';
      var name = params.payeeName || payload.payeeName || 'MetrePi';
      var note = params.note || payload.note || 'MetrePi ride';
      var q = 'upi://pay?pa=' + encodeURIComponent(payee) + '&pn=' + encodeURIComponent(name) + (amt ? '&am=' + encodeURIComponent(amt) : '') + '&cu=INR&tn=' + encodeURIComponent(note);
      return { upi: q };
    }

    default: throw new Error('Unknown action: ' + action);
  }
}
