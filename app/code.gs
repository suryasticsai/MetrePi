/**
 * MetrePi real app - Google Apps Script Web App backend.
 *
 * SETUP (see BACKEND_SETUP.md in this folder):
 * 1. Create a Google Sheet -> Extensions -> Apps Script -> paste this file into Code.gs.
 * 2. Set ADMIN_PHONES below to your 10-digit admin number.
 * 3. Run setupAll() once (creates tabs + Drive folder).
 * 4. Deploy -> New deployment -> Web app -> Execute as: Me, Who has access: Anyone.
 * 5. Paste the /exec URL into the app's Settings screen.
 *
 * Security note: this is a prototype backend. The Web App is public by design;
 * email OTP codes are sent by mail only (OTP_EXPOSE_CODE=false) and the ride
 * start OTP is never returned to unauthorised callers. Tokens are bearer tokens
 * in localStorage. For production use a real auth provider and server-side secrets.
 */

var ADMIN_PHONES = ['8341277189'];   // legacy; OTP is email-based
var ADMIN_EMAILS = ['gullyradar@gmail.com'];              // <-- add admin email(s) for OTP login
// OTP delivery via Gmail/Apps Script MailApp to registered email. Set false in production.
var OTP_EXPOSE_CODE = false;         // do NOT return OTP in responses; email only. Set true only for local testing
var REQUEST_TTL_MS = 10 * 60 * 1000; // passenger request / QR lifetime
var OFFER_TTL_MS = 60 * 1000;        // each counter offer lifetime
var SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

var TABS = {
  Settings: ['key', 'value'],
  EmailOTP: ['email', 'phone', 'purpose', 'code', 'expiresAt', 'used', 'createdAt'],
  OTP: ['phone', 'code', 'expiresAt', 'used', 'createdAt'], // legacy; not used for email OTP
  Sessions: ['token', 'phone', 'email', 'userId', 'role', 'createdAt', 'expiresAt'],
  Users: ['id', 'phone', 'email', 'name', 'role', 'status', 'preferredRate', 'upiId', 'pinHash', 'createdAt', 'updatedAt'],
  Drivers: ['id', 'userId', 'name', 'phone', 'email', 'vehicleNo', 'vehicleModel', 'vehicleType', 'licenseNo',
            'idProofType', 'idProofNo', 'route', 'preferredRate', 'mileage', 'photoFileId', 'photoUrl',
            'licenseFileId', 'licenseUrl', 'idFileId', 'idUrl', 'vehicleFileId', 'vehicleUrl',
            'status', 'approvedBy', 'approvedAt', 'note', 'createdAt'],
  Rides: ['id', 'passengerId', 'passengerName', 'passengerPhone', 'driverId', 'driverName',
          'from', 'to', 'fromLat', 'fromLng', 'toLat', 'toLng', 'km', 'etaMin', 'rate', 'fare',
          'status', 'mode', 'createdAt', 'expiresAt', 'agreedRate', 'agreedAt', 'startAt', 'endAt',
          'actualKm', 'finalFare', 'qrToken', 'startOtp', 'startOtpAt'],
  Offers: ['id', 'rideId', 'actor', 'role', 'rate', 'status', 'createdAt', 'expiresAt'],
  Trips: ['id', 'rideId', 'driverId', 'passengerId', 'agreedRate', 'startAt', 'endAt', 'actualKm', 'finalFare', 'status'],
  Events: ['at', 'kind', 'phone', 'rideId', 'data'],
  LocationPings: ['rideId', 'driverId', 'lat', 'lng', 'ts'],
  SOS: ['at', 'rideId', 'phone', 'note', 'lat', 'lng'],
  Disputes: ['id', 'at', 'rideId', 'raisedBy', 'reason', 'status'],
  Notifications: ['id', 'at', 'target', 'title', 'body', 'from', 'read', 'rideId'],
  Presence: ['userId', 'phone', 'email', 'name', 'role', 'lat', 'lng', 'vehicleNo', 'vehicleType', 'preferredRate', 'updatedAt'],
  CrowdReports: ['id', 'reg', 'route', 'occ', 'lat', 'lon', 'userId', 'role', 'busType', 'at'],
  Services: ['id', 'ownerId', 'ownerName', 'name', 'category', 'phone', 'upiId', 'area', 'lat', 'lon', 'note', 'indicators', 'rating', 'status', 'createdAt'],
  ServiceMessages: ['id', 'serviceId', 'fromId', 'fromName', 'text', 'at'],
  ServiceBookings: ['id', 'serviceId', 'serviceName', 'ownerId', 'userId', 'userName', 'status', 'note', 'amount', 'upiLink', 'createdAt', 'updatedAt']
};

var CONFIG = {
  requestTtlSecs: REQUEST_TTL_MS / 1000,
  offerTtlSecs: OFFER_TTL_MS / 1000,
  rateFloor: 8, rateCeiling: 25,
  registrationRequiredForDrivers: true,
  registrationOptionalForPassengers: true,
  storage: 'Google Sheets + Google Drive (KYC docs)',
  app: 'MetrePi real app'
};

/* ------------------------- Sheet helpers ------------------------- */
function ss() { return SpreadsheetApp.getActiveSpreadsheet(); }

function ensureSheet(name) {
  var sh = ss().getSheetByName(name);
  if (!sh) { sh = ss().insertSheet(name); sh.appendRow(TABS[name] || ['key']); sh.setFrozenRows(1); }
  return sh;
}


function ensureHeader(name, header) {
  var sh = ensureSheet(name);
  var last = Math.max(sh.getLastColumn(), 1);
  var hdrs = sh.getRange(1, 1, 1, last).getValues()[0].map(function (x) { return String(x); });
  if (hdrs.indexOf(header) === -1) { sh.getRange(1, last + 1).setValue(header); }
}

function readTab(name) {
  var sh = ensureSheet(name);
  var vals = sh.getDataRange().getValues();
  if (vals.length < 2) return [];
  var h = vals[0].map(function (x) { return String(x); });
  return vals.slice(1).map(function (r) {
    var o = {};
    for (var i = 0; i < h.length; i++) {
      if (!h[i]) continue;
      var v = r[i];
      o[h[i]] = (v && typeof v === 'object' && v.getTime) ? v.getTime() : v;
    }
    return o;
  });
}

function headersOf(name) {
  var sh = ensureSheet(name);
  var last = Math.max(sh.getLastColumn(), 1);
  var hs = [];
  try { hs = sh.getRange(1, 1, 1, last).getValues()[0].map(function (x) { return String(x); }); } catch (e) { hs = []; }
  // add any known columns that are missing, never reorder existing ones
  var missing = (TABS[name] || []).filter(function (h) { return hs.indexOf(h) === -1; });
  if (missing.length) {
    sh.getRange(1, hs.length + 1, 1, missing.length).setValues([missing]);
    hs = hs.concat(missing);
  }
  return hs.filter(function (h) { return h; });
}

function rowFor(name, obj) {
  // always follow the Sheet's real header order so values never land in the wrong column
  return headersOf(name).map(function (h) {
    var v = obj[h];
    if (v === null || v === undefined) return '';
    if (typeof v === 'object') return JSON.stringify(v);
    return v;
  });
}

function appendObj(name, obj) { ensureSheet(name).appendRow(rowFor(name, obj)); return obj; }

function upsert(name, keyField, keyValue, obj) {
  var rows = readTab(name);
  var idx = -1;
  for (var i = 0; i < rows.length; i++) { if (String(rows[i][keyField]) === String(keyValue)) { idx = i; break; } }
  if (idx >= 0) {
    rows[idx] = Object.assign({}, rows[idx], obj);
    var sh = ensureSheet(name);
    var row = rowFor(name, rows[idx]);
    sh.getRange(idx + 2, 1, 1, row.length).setValues([row]);
    return rows[idx];
  }
  return appendObj(name, obj);
}

function findRow(name, field, value) {
  var rows = readTab(name);
  for (var i = 0; i < rows.length; i++) { if (String(rows[i][field]) === String(value)) return rows[i]; }
  return null;
}

function now() { return Date.now(); }
function uid(p) { return (p || 'id') + '_' + Utilities.getUuid().replace(/-/g, '').slice(0, 12); }

function setupAll() {
  Object.keys(TABS).forEach(function (n) { ensureSheet(n); });
  ensureHeader('Users', 'email'); ensureHeader('Sessions', 'email'); ensureHeader('Drivers', 'email'); ensureHeader('Users', 'pinHash');
  getFolder();
  return { ok: true, tabs: Object.keys(TABS), folderId: getSetting('driveFolderId') };
}


/* ------------------------- Email (HTML) ------------------------- */
var EMAIL_LOGO = 'https://raw.githubusercontent.com/suryasticsai/MetrePi/main/metrepi-logo.png?v=b95b9200';
var EMAIL_BRAND = '#0f6b5c';

function emailLayout_(heading, inner) {
  return '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>' +
    '<body style="margin:0;padding:0;background:#f3f7f6;font-family:Segoe UI,Arial,Helvetica,sans-serif;color:#0f1a17">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f3f7f6;padding:24px 12px"><tr><td align="center">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:18px;overflow:hidden;box-shadow:0 8px 30px rgba(15,60,52,.08)">' +
    '<tr><td bgcolor="#0f6b5c" style="background:#0f6b5c;padding:26px 24px;text-align:center">' +
      '<img src="' + EMAIL_LOGO + '" width="64" height="64" alt="MetrePi" style="border-radius:50%;display:block;margin:0 auto 10px;border:3px solid rgba(255,255,255,.35)" />' +
      '<div style="color:#ffffff;font-size:24px;font-weight:800;letter-spacing:-.5px">Metre<span style="color:#f5a524">Pi</span></div>' +
      '<div style="color:#cfe6e0;font-size:12px;margin-top:4px">One commitment for your ride</div>' +
    '</td></tr>' +
    '<tr><td style="padding:28px 24px 8px"><h1 style="margin:0 0 14px;font-size:22px;color:#0f1a17;letter-spacing:-.4px">' + heading + '</h1>' + inner + '</td></tr>' +
    '<tr><td style="padding:4px 24px 26px"><div style="border-top:1px solid #e2ebe8;padding-top:16px;text-align:center;color:#5f716c;font-size:12px;line-height:1.6">' +
      '<b style="color:#0f6b5c">MetrePi</b> - Agree a per-km fare - Zero commission<br/>' +
      '<a href="https://suryasticsai.github.io/MetrePi/app/" style="color:#148a76;text-decoration:none">Open MetrePi</a> - ' +
      '<a href="https://github.com/suryasticsai/MetrePi" style="color:#148a76;text-decoration:none">GitHub</a> - Guntur, India' +
    '</div></td></tr></table>' +
    '<div style="max-width:560px;margin:14px auto 0;text-align:center;color:#8fa8a0;font-size:11px;line-height:1.6">' +
      'You received this email because of activity on a MetrePi account linked to this address.<br/>' +
      'MetrePi never holds your money. Pay drivers directly by cash or UPI.' +
    '</div></td></tr></table></body></html>';
}

function logoBlob_() {
  // Small resized logo first (reliable inline CID in Gmail), then the full logo
  // from two CDNs. Remote <img> alone is blocked by Gmail by default, which is
  // why the logo previously appeared missing.
  var candidates = [
    'https://images.weserv.nl/?url=cdn.jsdelivr.net/gh/suryasticsai/MetrePi@main/metrepi-logo.png%3Fv%3Db95b9200&w=160&output=png',
    'https://cdn.jsdelivr.net/gh/suryasticsai/MetrePi@main/metrepi-logo.png?v=b95b9200',
    EMAIL_LOGO
  ];
  for (var i = 0; i < candidates.length; i++) {
    try {
      var r = UrlFetchApp.fetch(candidates[i], { muteHttpExceptions: true, followRedirects: true });
      if (r.getResponseCode() === 200) {
        var blob = r.getBlob();
        var ct = '';
        try { ct = r.getHeaders()['Content-Type'] || ''; } catch (e2) {}
        if (!ct || ct.indexOf('image/') === 0) return blob.setName('metrepi-logo.png').setContentType('image/png');
      }
    } catch (e) {}
  }
  return null;
}

function sendMail_(to, subject, text, html) {
  // Inline the logo as a CID attachment so it shows even when remote images are blocked.
  var logo = logoBlob_();
  var htmlBody;
  if (logo) {
    htmlBody = String(html).split(EMAIL_LOGO).join('cid:logo');
  } else {
    // Never show a broken image: swap the <img> for a styled monogram.
    var monogram = '<div style="width:64px;height:64px;margin:0 auto 10px;border-radius:50%;background:#f5a524;color:#0f6b5c;font-size:26px;font-weight:900;line-height:64px;border:3px solid rgba(255,255,255,.35)">M</div>';
    htmlBody = String(html).replace(/<img[^>]*>/, monogram);
  }
  var opts = { to: to, subject: subject, body: text, htmlBody: htmlBody, name: 'MetrePi' };
  if (logo) opts.inlineImages = { logo: logo };
  try {
    MailApp.sendEmail(opts);
    return true;
  } catch (e) {
    try {
      GmailApp.sendEmail(to, subject, text, { htmlBody: htmlBody, name: 'MetrePi', inlineImages: logo ? { logo: logo } : {} });
      return true;
    } catch (e2) { return false; }
  }
}

function emailOtp_(email, code) {
  var inner = '<p style="margin:0 0 14px;font-size:14px;color:#3d4d49">Use this one-time code to verify your account. It expires in <b>5 minutes</b>.</p>' +
    '<div style="text-align:center;padding:18px 10px;background:#e6f4f1;border-radius:14px;font-size:38px;font-weight:900;letter-spacing:10px;color:#0f6b5c">' + code + '</div>' +
    '<p style="margin:14px 0 0;font-size:13px;color:#5f716c">Did not request this? You can safely ignore this email: no change happens without the code.</p>';
  sendMail_(email, 'MetrePi: your verification code', 'Your MetrePi verification code is ' + code + '. It expires in 5 minutes. If you did not request it, ignore this email.', emailLayout_('Verify your email', inner));
}

function emailWelcome_(email, name) {
  var inner = '<p style="margin:0 0 12px;font-size:14px;color:#3d4d49">Hi <b>' + (name || 'there') + '</b>, welcome to the MetrePi family!</p>' +
    '<p style="margin:0 0 12px;font-size:14px;color:#3d4d49">Your account is registered. You can now request a ride, agree a per-km fare and share a QR with a driver.</p>' +
    '<div style="background:#fff4df;border-radius:12px;padding:12px 14px;font-size:13px;color:#7a5200">Tip: passengers can share a QR without registering. Drivers need registration and admin approval.</div>' +
    '<p style="margin:14px 0 0;font-size:14px;color:#3d4d49">Happy & safe journeys,<br/><b>Team MetrePi</b></p>';
  sendMail_(email, 'Welcome to MetrePi', 'Welcome to MetrePi! Your account is registered.', emailLayout_('Welcome aboard', inner));
}

function emailKycAdmin_(driver) {
  var admins = (ADMIN_EMAILS || []).filter(function (a) { return a && isEmail(a); });
  if (!admins.length) return;
  var inner = '<p style="margin:0 0 12px;font-size:14px;color:#3d4d49">A driver submitted KYC documents and needs your approval.</p>' +
    '<table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;font-size:14px">' +
    '<tr><td style="padding:8px 0;color:#5f716c">Name</td><td style="padding:8px 0;text-align:right"><b>' + (driver.name || '') + '</b></td></tr>' +
    '<tr><td style="padding:8px 0;color:#5f716c">Vehicle</td><td style="padding:8px 0;text-align:right"><b>' + (driver.vehicleNo || '') + ' - ' + (driver.vehicleType || '') + '</b></td></tr>' +
    '<tr><td style="padding:8px 0;color:#5f716c">Licence</td><td style="padding:8px 0;text-align:right"><b>' + (driver.licenseNo || '') + '</b></td></tr>' +
    '</table>' +
    '<p style="margin:14px 0 0;font-size:13px;color:#5f716c">Open the admin panel to review the uploaded documents and approve or reject.</p>';
  admins.forEach(function (a) { sendMail_(a, 'MetrePi - driver KYC awaiting approval', 'Driver ' + driver.name + ' submitted KYC.', emailLayout_('New driver KYC', inner)); });
}

function emailAdminNotice_(to, title, body) {
  var inner = '<p style="margin:0;font-size:14px;line-height:1.6;color:#3d4d49">' + body + '</p>' +
    '<p style="margin:14px 0 0;font-size:12px;color:#8fa8a0">Sent by the MetrePi admin team.</p>';
  sendMail_(to, title || 'MetrePi notice', body, emailLayout_(title || 'MetrePi notice', inner));
}

/* ------------------------- Drive ------------------------- */
function getSetting(k) {
  var r = findRow('Settings', 'key', k);
  return r ? r.value : '';
}
function setSetting(k, v) { upsert('Settings', 'key', k, { key: k, value: v }); }

function getFolder() {
  var id = getSetting('driveFolderId');
  if (id) { try { return DriveApp.getFolderById(String(id)); } catch (e) {} }
  var f = DriveApp.createFolder('MetrePi KYC');
  setSetting('driveFolderId', f.getId());
  return f;
}

function uploadFile(payload) {
  var raw = String(payload.data || '');
  if (!raw) throw new Error('Empty file data');
  // accept either raw base64 or a full data:...;base64,... URL
  if (raw.indexOf('base64,') !== -1) raw = raw.split('base64,')[1];
  var bytes;
  try { bytes = Utilities.base64Decode(raw); }
  catch (e) { throw new Error('Could not decode uploaded file'); }
  var blob = Utilities.newBlob(bytes, payload.mime || 'application/octet-stream', payload.name || 'document');
  var file = getFolder().createFile(blob);
  try { file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW); } catch (e) {}
  return { fileId: file.getId(), url: file.getUrl(), name: file.getName() };
}

/* ------------------------- Auth ------------------------- */
function normPhone(p) { return String(p || '').replace(/\D/g, '').slice(-10); }
function normEmail(e) { return String(e || '').trim().toLowerCase(); }
function isEmail(e) { return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e); }

function sessionOf(params) {
  var token = params.token || '';
  if (!token) return null;
  var s = findRow('Sessions', 'token', token);
  if (!s || Number(s.expiresAt) < now() || s.used) return null;
  var user = findRow('Users', 'email', s.email) || findRow('Users', 'phone', s.phone);
  return { token: token, phone: s.phone, email: s.email || (user ? user.email : ''), user: user };
}

function requireAuth(params, roles) {
  var s = sessionOf(params);
  if (!s) throw new Error('Login required');
  if (s.user && s.user.role === 'admin') return s;
  if (roles && roles.indexOf(s.user ? s.user.role : '') === -1) throw new Error('Not allowed for this account');
  return s;
}

function sendOtp(payload) {
  var phone = normPhone(payload.phone || '');
  var email = normEmail(payload.email || payload.mail || payload.registeredEmail || payload.registeredMail || '');
  if (!email && phone) { var u = findRow('Users', 'phone', phone); email = normEmail(u && u.email); }
  if (!isEmail(email)) throw new Error('Enter a valid registered email address');
  // simple rate limit: max 5 OTPs per email per 15 minutes
  var recent = readTab('EmailOTP').filter(function (r) { return String(r.email) === email && Number(r.createdAt) > now() - 15 * 60 * 1000; });
  if (recent.length >= 5) throw new Error('Too many OTP requests. Try again later.');
  var purpose = payload.purpose || '';
  var code = String(Math.floor(100000 + Math.random() * 900000));
  appendObj('EmailOTP', { email: email, phone: phone, purpose: purpose, code: code, expiresAt: now() + 5 * 60 * 1000, used: false, createdAt: now() });
  var subject = 'MetrePi: your verification code';
  var body = 'Your MetrePi one-time code is ' + code + '. It expires in 5 minutes.';
  emailOtp_(email, code);
  var out = { email: email, sentViaEmail: true, note: 'OTP sent to your registered email.' };
  if (OTP_EXPOSE_CODE) { out.devCode = code; out.note = 'Demo: code returned here and emailed. Set OTP_EXPOSE_CODE=false in production.'; }
  return out;
}

function registerWithOtp(payload) {
  var name = String(payload.name || '').trim();
  var phone = normPhone(payload.phone || '');
  var email = normEmail(payload.email || '');
  var pin = String(payload.pin || '').trim();
  var pinConfirm = String(payload.pinConfirm || payload.pin2 || payload.confirmPin || '').trim();
  if (!name) throw new Error('Name is required');
  if (phone && phone.length !== 10) throw new Error('Enter a valid 10-digit phone number');
  if (!isEmail(email)) throw new Error('Enter a valid email');
  if (!/^\d{4}$/.test(pin)) throw new Error('PIN must be 4 digits');
  if (pin !== pinConfirm) throw new Error('PINs do not match');
  var v = verifyOtp(Object.assign({}, payload, { email: email, phone: phone, purpose: 'signup' }));
  var user = upsert('Users', 'email', email, {
    id: v.user.id, phone: phone, email: email, name: name,
    role: v.user.role || 'user', status: v.user.status || 'BASIC',
    preferredRate: v.user.preferredRate || 12, upiId: v.user.upiId || '',
    pinHash: hashPin(pin, phone), updatedAt: now()
  });
  try { emailWelcome_(email, name); } catch (e) {}
  appendObj('Events', { at: now(), kind: 'user_registered', phone: phone, rideId: '', data: JSON.stringify({ intent: payload.intent || 'passenger', email: email }) });
  return { token: v.token, user: user, driver: findRow('Drivers', 'userId', user.id) };
}

function hashPin(pin, phone) {
  return Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, pin + ':' + phone, Utilities.Charset.UTF_8));
}

function loginWithPin(payload) {
  var raw = String(payload.phone || payload.number || payload.email || payload.login || '').trim();
  var pin = String(payload.pin || '').trim();
  var em = normEmail(raw); var phone = normPhone(raw);
  if (!raw) throw new Error('Enter email or phone number');
  if (!/^\d{4}$/.test(pin)) throw new Error('PIN must be 4 digits');
  var user = findRow('Users', 'email', em) || findRow('Users', 'phone', phone);
  if (!user) throw new Error('Account not found');
  var secret = user.phone || phone || '';
  if (!user.pinHash || String(user.pinHash) !== hashPin(pin, secret)) throw new Error('Invalid PIN');
  var token = uid('t') + uid('r');
  appendObj('Sessions', { token: token, phone: user.phone, email: user.email, userId: user.id, role: user.role, createdAt: now(), expiresAt: now() + SESSION_TTL_MS, used: false });
  return { token: token, user: user, driver: findRow('Drivers', 'userId', user.id) };
}

function verifyOtp(payload) {
  var email = normEmail(payload.email || payload.mail || payload.registeredEmail || payload.registeredMail || '');
  var phone = normPhone(payload.phone || '');
  if (!email && phone) { var pu = findRow('Users', 'phone', phone); email = normEmail(pu && pu.email); }
  var code = String(payload.code || '');
  var rows = readTab('EmailOTP');
  var found = null;
  for (var i = rows.length - 1; i >= 0; i--) {
    if (String(rows[i].email) === email && String(rows[i].code) === code && !rows[i].used && Number(rows[i].expiresAt) > now()) { found = rows[i]; break; }
  }
  if (!found) throw new Error('Invalid or expired OTP');
  upsert('EmailOTP', 'createdAt', found.createdAt, { email: email, code: code, used: true });

  var user = findRow('Users', 'email', email) || findRow('Users', 'phone', phone);
  var isAdmin = ADMIN_PHONES.indexOf(phone) !== -1 || (ADMIN_EMAILS && ADMIN_EMAILS.indexOf(email) !== -1);
  if (!user) {
    user = appendObj('Users', {
      id: uid('u'), phone: phone, email: email, name: isAdmin ? 'Admin' : (payload.name || email.split('@')[0]),
      role: isAdmin ? 'admin' : 'user', status: isAdmin ? 'APPROVED' : 'BASIC',
      preferredRate: 12, upiId: '', createdAt: now(), updatedAt: now()
    });
  }
  var token = uid('t') + uid('r');
  appendObj('Sessions', { token: token, phone: user.phone || phone, email: email, userId: user.id, role: user.role, createdAt: now(), expiresAt: now() + SESSION_TTL_MS, used: false });
  return { token: token, user: user, driver: findRow('Drivers', 'userId', user.id) };
}

function registerUser(payload, params) {
  var s = requireAuth(params);
  var email = s.email || s.user.email || '';
  var u = upsert('Users', 'email', email, {
    id: s.user.id, phone: payload.phone || s.user.phone || '', email: email, name: payload.name || s.user.name,
    role: s.user.role, status: s.user.status || 'BASIC',
    preferredRate: payload.preferredRate || s.user.preferredRate || 12,
    upiId: payload.upiId || '', updatedAt: now()
  });
  return u;
}

function registerDriver(payload, params) {
  var s = requireAuth(params);
  var d = {
    id: uid('drv'), userId: s.user.id, name: payload.name || s.user.name, phone: payload.phone || s.user.phone || '', email: s.email || s.user.email || '',
    vehicleNo: payload.vehicleNo || '', vehicleModel: payload.vehicleModel || '',
    vehicleType: payload.vehicleType || 'Auto', licenseNo: payload.licenseNo || '',
    idProofType: payload.idProofType || 'Aadhaar', idProofNo: payload.idProofNo || '',
    route: payload.route || '', preferredRate: payload.preferredRate || 12, mileage: payload.mileage || payload.vehicleMileage || '',
    photoFileId: payload.photoFileId || '', photoUrl: payload.photoUrl || '',
    licenseFileId: payload.licenseFileId || '', licenseUrl: payload.licenseUrl || '',
    idFileId: payload.idFileId || '', idUrl: payload.idUrl || '',
    vehicleFileId: payload.vehicleFileId || '', vehicleUrl: payload.vehicleUrl || '',
    status: 'PENDING', note: '', createdAt: now()
  };
  var existing = findRow('Drivers', 'userId', s.user.id);
  if (existing) {
    d.id = existing.id; d.status = 'PENDING'; d.createdAt = existing.createdAt;
    upsert('Drivers', 'userId', s.user.id, d);
  } else { appendObj('Drivers', d); }
  upsert('Users', 'email', (s.email || s.user.email || ''), { id: s.user.id, email: (s.email || s.user.email || ''), phone: payload.phone || s.user.phone || '', name: d.name, role: 'driver', status: 'PENDING', updatedAt: now() });
  appendObj('Events', { at: now(), kind: 'driver_kyc_submitted', phone: s.phone || '', rideId: '', data: JSON.stringify({ id: d.id, name: d.name }) });
  // notify admin by email (branded template)
  try { emailKycAdmin_(d); } catch (e) {}
  return d;
}

function adminListDrivers(params) {
  requireAuth(params, ['admin']);
  return readTab('Drivers');
}
function adminApprove(payload, params) {
  requireAuth(params, ['admin']);
  var d = findRow('Drivers', 'id', payload.id);
  if (!d) throw new Error('Driver not found');
  var status = payload.approve ? 'APPROVED' : 'REJECTED';
  var upd = { status: status, approvedBy: sessionOf(params).email || sessionOf(params).phone, approvedAt: now(), note: payload.note || '' };
  if (payload.approve) {
    // Approved documents become public view links for passengers.
    ['photoFileId', 'licenseFileId', 'idFileId', 'vehicleFileId'].forEach(function (k) {
      var fid = d[k];
      if (!fid) return;
      try {
        var f = DriveApp.getFileById(String(fid));
        f.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
        upd[k.replace('FileId', 'Url')] = f.getUrl();
      } catch (e) {}
    });
  }
  upsert('Drivers', 'id', payload.id, upd);
  // Reflect on the driver's account row. Match by userId first (the Drivers row
  // stores it), then email, then phone — phone alone is fragile (may be blank).
  var owner = (d.userId ? findRow('Users', 'id', d.userId) : null)
    || (d.email ? findRow('Users', 'email', d.email) : null)
    || (d.phone ? findRow('Users', 'phone', d.phone) : null);
  if (owner) {
    upsert('Users', 'email', owner.email || d.email, {
      id: owner.id, email: owner.email || d.email || '', phone: owner.phone || d.phone || '',
      name: owner.name || d.name, role: 'driver', status: status,
      preferredRate: owner.preferredRate || d.preferredRate || 12,
      upiId: owner.upiId || '', updatedAt: now()
    });
  }
  appendObj('Events', { at: now(), kind: approve ? 'driver_approved' : 'driver_rejected', phone: d.phone || '', rideId: '', data: JSON.stringify({ driverId: d.id, name: d.name }) });
  return { id: payload.id, status: status, documents: upd };
}

// Public driver profile: approved drivers only, no phone/email/ID numbers.
function getPublicDriver(params) {
  var d = findRow('Drivers', 'id', params.driverId || '');
  if (!d || d.status !== 'APPROVED') throw new Error('Driver not approved');
  return {
    id: d.id, name: d.name, vehicleNo: d.vehicleNo, vehicleModel: d.vehicleModel, vehicleType: d.vehicleType,
    licenseNo: d.licenseNo, route: d.route, preferredRate: d.preferredRate, mileage: d.mileage,
    status: d.status, approved: true, photoUrl: d.photoUrl, licenseUrl: d.licenseUrl,
    idUrl: d.idUrl, vehicleUrl: d.vehicleUrl
  };
}


function sendMessage(payload, params) {
  var s = sessionOf(params);
  var text = String(payload.text || '').slice(0, 500);
  if (!text) throw new Error('Empty message');
  var by = payload.by || (s && s.user ? s.user.role : 'guest');
  var name = payload.name || (s && s.user ? s.user.name : 'Guest');
  var id = String(payload.id || uid('msg'));
  appendObj('Events', { at: now(), kind: 'chat', phone: s ? s.phone : (payload.phone || ''), rideId: payload.rideId || '', data: JSON.stringify({ id: id, by: by, name: name, text: text }) });
  return { ok: true, id: id };
}

function listMessages(params) {
  var rideId = String(params.rideId || '');
  if (!rideId) return [];
  return readTab('Events').filter(function (e) { return e.kind === 'chat' && String(e.rideId) === rideId; }).slice(-50).map(function (e) {
    var d = {}; try { d = JSON.parse(e.data || '{}'); } catch (x) {}
    return { id: d.id || '', at: e.at, phone: e.phone, by: d.by || '', name: d.name || '', text: d.text || '' };
  });
}

function listNotifications(params) {
  var s = requireAuth(params);
  var role = s.user ? s.user.role : 'user';
  var driver = s.user ? findRow('Drivers', 'userId', s.user.id) : null;
  var isDriver = role === 'driver' || !!driver;
  return readTab('Notifications').filter(function (n) {
    var t = String(n.target || 'all');
    if (t === 'all') return true;
    if (t.indexOf('driver:') === 0) return !!(driver && String(driver.id) === t.slice(7));
    if (t === 'drivers') return isDriver;
    if (t === 'users') return !isDriver;
    return true;
  }).sort(function (a, b) { return Number(b.at || 0) - Number(a.at || 0); }).slice(0, 50);
}

// Live presence (bitchat-style discovery): signed-in users broadcast position;
// maps show nearby drivers/passengers. Phone/email are never exposed.
function savePresence(payload, params) {
  var s = requireAuth(params);
  var lat = coord_(payload.lat, -90, 90);
  var lng = coord_(payload.lng, -180, 180);
  if (lat === '' || lng === '') throw new Error('Invalid location');
  var drv = findRow('Drivers', 'userId', s.user.id);
  var role = drv ? 'driver' : (s.user.role === 'admin' ? 'admin' : 'passenger');
  upsert('Presence', 'email', s.email || s.user.email || '', {
    userId: s.user.id, phone: s.phone || s.user.phone || '', email: s.email || s.user.email || '',
    name: (drv && drv.name) || s.user.name || 'User', role: role,
    lat: lat, lng: lng,
    vehicleNo: drv ? drv.vehicleNo || '' : '', vehicleType: drv ? drv.vehicleType || '' : '',
    preferredRate: drv ? (drv.preferredRate || '') : (s.user.preferredRate || ''),
    updatedAt: now()
  });
  return { ok: true };
}

function listPresence(params) {
  requireAuth(params);
  var cutoff = now() - 3 * 60 * 1000;
  return readTab('Presence').filter(function (p) {
    return Number(p.updatedAt || 0) > cutoff && p.lat !== '' && p.lat !== undefined && p.lng !== '' && p.lng !== undefined;
  }).map(function (p) {
    var drv = p.userId ? findRow('Drivers', 'userId', p.userId) : null;
    return {
      userId: p.userId, driverId: drv ? drv.id : '', name: p.name || 'User', role: p.role || 'passenger',
      lat: Number(p.lat), lng: Number(p.lng), vehicleNo: p.vehicleNo || '', vehicleType: p.vehicleType || '',
      preferredRate: p.preferredRate || '', photoUrl: drv ? (drv.photoUrl || '') : '', updatedAt: Number(p.updatedAt || 0)
    };
  });
}

// Passenger crowd reports for buses: missing route numbers and how full it is.
// Public read/write (no PII beyond an optional user id) so every device sees
// the same picture; identical reports from one user are de-duplicated.
function saveCrowdReport(payload, params) {
  var s = sessionOf(params);
  var userId = s && s.user ? s.user.id : (payload.userId ? String(payload.userId).slice(0, 40) : 'guest');
  var reg = String(payload.reg || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 20);
  if (!reg) throw new Error('Bus registration required');
  var route = payload.route ? String(payload.route).toUpperCase().replace(/[^A-Z0-9\/-]/g, '').slice(0, 12) : '';
  var occ = String(payload.occ || '').toLowerCase();
  if (['', 'none', 'seats', 'busy', 'full'].indexOf(occ) === -1) throw new Error('Invalid occupancy');
  var busType = String(payload.busType || '').toLowerCase();
  if (['ordinary', 'metro-express', 'metro-deluxe', 'other'].indexOf(busType) === -1) busType = '';
  if (!route && (!occ || occ === 'none') && !busType) throw new Error('Send a route, occupancy or bus type');
  var lat = payload.lat !== undefined ? coord_(payload.lat, -90, 90) : '';
  var lng = payload.lon !== undefined ? coord_(payload.lon, -180, 180) : '';
  var role = String(payload.role || '');
  if (['driver', 'passenger', 'admin'].indexOf(role) === -1) role = s && s.user && s.user.role === 'admin' ? 'admin' : 'passenger';
  // Only a real driver account can claim a driver confirmation.
  if (role === 'driver') {
    var drv = s && s.user ? findRow('Drivers', 'userId', s.user.id) : null;
    if (!drv || String(drv.status) !== 'APPROVED') role = 'passenger';
  }
  var id = String(payload.id || uid('crowd')).slice(0, 60);
  var at = now();

  var rows = readTab('CrowdReports');
  for (var i = 0; i < rows.length; i++) {
    var r = rows[i];
    // one user's identical report within 30 min counts once
    if (String(r.id) === id) return { ok: true, id: id, duplicate: true };
    if (String(r.userId) === userId && String(r.reg) === reg && String(r.route || '') === route &&
        String(r.occ || '') === (occ === 'none' ? '' : occ) && at - Number(r.at || 0) < 30 * 60 * 1000) {
      return { ok: true, id: r.id, duplicate: true };
    }
  }
  appendObj('CrowdReports', { id: id, reg: reg, route: route, occ: occ === 'none' ? '' : occ, lat: lat, lon: lng, userId: userId, role: role, busType: busType, at: at });
  return { ok: true, id: id };
}

function listCrowdReports(params) {
  var since = Number(params.since || 0) || (now() - 24 * 60 * 60 * 1000);
  var cutoff = now() - 7 * 24 * 60 * 60 * 1000;
  var rows = readTab('CrowdReports').filter(function (r) {
    return Number(r.at || 0) >= Math.max(since, cutoff) && r.reg;
  }).slice(-800);

  // Majority occupancy per bus per hour, then each reporter's agreement rate.
  var groups = {};
  rows.forEach(function (r) {
    if (!r.occ) return;
    var key = String(r.reg) + '|' + Math.floor(Number(r.at) / 3600000);
    groups[key] = groups[key] || {};
    groups[key][r.occ] = (groups[key][r.occ] || 0) + 1;
  });
  var majority = {};
  Object.keys(groups).forEach(function (k) {
    var best = '', n = -1;
    Object.keys(groups[k]).forEach(function (v) { if (groups[k][v] > n) { n = groups[k][v]; best = v; } });
    majority[k] = best;
  });
  var users = {};
  rows.forEach(function (r) {
    if (!r.occ || !r.userId) return;
    var u = users[r.userId] = users[r.userId] || { n: 0, ok: 0 };
    var key = String(r.reg) + '|' + Math.floor(Number(r.at) / 3600000);
    u.n++;
    if (majority[key] === r.occ) u.ok++;
  });

  return rows.map(function (r) {
    var u = users[r.userId];
    var acc = u && u.n >= 3 ? u.ok / u.n : 0.5;         // no history → neutral
    var base = String(r.role) === 'driver' ? 2.5 : 1;    // driver confirmations count more
    var weight = Math.round(base * (0.5 + acc) * 10) / 10;
    // no user ids leave the backend
    return { id: r.id, reg: r.reg, route: r.route || '', occ: r.occ || '', lat: r.lat, lon: r.lon, role: r.role || '', busType: r.busType || '', weight: weight, at: Number(r.at || 0) };
  });
}

/* ------------------------- Nearby services marketplace ------------------------- */

function listServices(params) {
  var s = sessionOf(params);
  var q = String(params.q || '').toLowerCase();
  return readTab('Services').filter(function (x) {
    if (String(x.status || 'active') !== 'active') return false;
    if (!q) return true;
    return (String(x.name || '') + ' ' + String(x.category || '') + ' ' + String(x.area || '')).toLowerCase().indexOf(q) !== -1;
  }).map(function (x) {
    var out = {
      id: x.id, ownerId: x.ownerId, ownerName: x.ownerName, name: x.name, category: x.category,
      area: x.area, lat: Number(x.lat), lon: Number(x.lon), note: x.note, indicators: x.indicators || '',
      rating: Number(x.rating || 0), createdAt: Number(x.createdAt || 0), mine: !!(s && s.user && s.user.id === x.ownerId)
    };
    // contact details only for signed-in users
    if (s) { out.phone = x.phone || ''; out.upiId = x.upiId || ''; }
    return out;
  });
}

function saveService(payload, params) {
  var s = requireAuth(params);
  var name = String(payload.name || '').trim().slice(0, 60);
  if (!name) throw new Error('Service name required');
  var lat = coord_(payload.lat, -90, 90);
  var lon = coord_(payload.lon, -180, 180);
  var existing = findRow('Services', 'ownerId', s.user.id);
  var saved = upsert('Services', 'ownerId', s.user.id, {
    id: existing ? existing.id : uid('svc'),
    ownerId: s.user.id,
    ownerName: (s.user && s.user.name) || '',
    name: name,
    category: String(payload.category || 'other').slice(0, 20),
    phone: String(payload.phone || (s.user && s.user.phone) || '').slice(0, 20),
    upiId: String(payload.upiId || (s.user && s.user.upiId) || '').slice(0, 60),
    area: String(payload.area || '').slice(0, 60),
    lat: lat, lon: lon,
    note: String(payload.note || '').slice(0, 240),
    indicators: String(payload.indicators || '').slice(0, 200),
    rating: Number(payload.rating || 0),
    status: 'active',
    createdAt: existing ? existing.createdAt : now()
  });
  return saved;
}

function deleteService(payload, params) {
  var s = requireAuth(params);
  var svc = findRow('Services', 'id', String(payload.id || ''));
  if (!svc) throw new Error('Service not found');
  if (String(svc.ownerId) !== String(s.user.id) && s.user.role !== 'admin') throw new Error('Not your service');
  upsert('Services', 'id', svc.id, { status: 'deleted' });
  return { ok: true };
}

function listServiceMessages(params) {
  requireAuth(params);
  var id = String(params.serviceId || '');
  return readTab('ServiceMessages').filter(function (m) { return String(m.serviceId) === id; }).slice(-100);
}

function sendServiceMessage(payload, params) {
  var s = requireAuth(params);
  var svc = findRow('Services', 'id', String(payload.serviceId || ''));
  if (!svc) throw new Error('Service not found');
  var text = String(payload.text || '').trim().slice(0, 500);
  if (!text) throw new Error('Message required');
  var msg = appendObj('ServiceMessages', {
    id: uid('smsg'), serviceId: svc.id, fromId: s.user.id,
    fromName: (s.user && s.user.name) || 'User', text: text, at: now()
  });
  // ping the provider (unless they wrote it)
  if (String(svc.ownerId) !== String(s.user.id)) {
    appendObj('Notifications', {
      id: uid('notif'), at: now(), target: svc.ownerId, title: 'New service message',
      body: text.slice(0, 120) + ' — ' + ((s.user && s.user.name) || 'A customer'),
      from: (s.user && s.user.name) || 'MetrePi', read: '', rideId: ''
    });
  }
  return msg;
}

function createServiceBooking(payload, params) {
  var s = requireAuth(params);
  var svc = findRow('Services', 'id', String(payload.serviceId || ''));
  if (!svc) throw new Error('Service not found');
  var amount = Number(payload.amount || 0);
  if (!(amount >= 0)) amount = 0;
  var upi = '';
  if (svc.upiId && amount > 0) {
    upi = 'upi://pay?pa=' + encodeURIComponent(svc.upiId) + '&pn=' + encodeURIComponent(svc.name || 'Service') +
      '&am=' + encodeURIComponent(amount) + '&cu=INR&tn=' + encodeURIComponent('MetrePi service booking');
  }
  return appendObj('ServiceBookings', {
    id: uid('sbook'), serviceId: svc.id, serviceName: svc.name, ownerId: svc.ownerId,
    userId: s.user.id, userName: (s.user && s.user.name) || '', status: 'requested',
    note: String(payload.note || '').slice(0, 200), amount: amount ? String(amount) : '',
    upiLink: upi, createdAt: now(), updatedAt: now()
  });
}

function listServiceBookings(params) {
  var s = requireAuth(params);
  return readTab('ServiceBookings').filter(function (b) {
    return String(b.userId) === String(s.user.id) || String(b.ownerId) === String(s.user.id) || s.user.role === 'admin';
  }).slice(-100);
}

function updateServiceBooking(payload, params) {
  var s = requireAuth(params);
  var b = findRow('ServiceBookings', 'id', String(payload.id || ''));
  if (!b) throw new Error('Booking not found');
  var mine = String(b.userId) === String(s.user.id);
  var owner = String(b.ownerId) === String(s.user.id);
  if (!mine && !owner && s.user.role !== 'admin') throw new Error('Not your booking');
  var status = String(payload.status || '').toLowerCase();
  var allowed = owner ? ['accepted', 'declined', 'completed'] : ['cancelled'];
  if (s.user.role === 'admin') allowed = ['accepted', 'declined', 'completed', 'cancelled'];
  if (allowed.indexOf(status) === -1) throw new Error('Invalid status');
  return upsert('ServiceBookings', 'id', b.id, { status: status, updatedAt: now() });
}

// Passenger taps a nearby driver on the radar map → that driver gets pinged.
function pingDriver(payload, params) {
  var s = requireAuth(params);
  var drv = findRow('Drivers', 'id', String(payload.driverId || ''));
  if (!drv) throw new Error('Driver not found');
  var body = 'New ride request: ' + (payload.from || 'Pickup') + ' → ' + (payload.to || 'Drop')
    + (payload.km ? (' · ' + payload.km + ' km') : '') + (payload.rate ? (' · ₹' + payload.rate + '/km') : '')
    + '. Open Requests to accept and negotiate.';
  var id = uid('notif');
  appendObj('Notifications', { id: id, at: now(), target: 'driver:' + drv.id, title: 'Ride requested you', body: body, from: s.email || s.phone || '', read: false, rideId: payload.rideId || '' });
  appendObj('Events', { at: now(), kind: 'driver_pinged', phone: s.phone || '', rideId: payload.rideId || '', data: JSON.stringify({ driverId: drv.id }) });
  return { ok: true, id: id };
}

function adminNotify(payload, params) {
  requireAuth(params, ['admin']);
  var title = payload.title || 'MetrePi notice';
  var body = payload.body || payload.message || '';
  var target = payload.target || payload.to || 'all'; // all | users | drivers
  var recipients = [];
  if (target === 'all' || target === 'users') recipients = recipients.concat(readTab('Users').map(function(u){ return { email: u.email, name: u.name }; }));
  if (target === 'all' || target === 'drivers') recipients = recipients.concat(readTab('Drivers').map(function(d){ return { email: d.email || '', name: d.name }; }));
  appendObj('Notifications', { id: uid('notif'), at: now(), target: target, title: title, body: body, from: sessionOf(params).email || 'admin', read: false, rideId: payload.rideId || '' });
  // email recipients with a real address
  recipients.forEach(function(r){ if (r.email && isEmail(r.email)) { try { emailAdminNotice_(r.email, title, body); } catch(e){} } });
  appendObj('Events', { at: now(), kind: 'admin_notification', phone: sessionOf(params).phone || '', rideId: '', data: JSON.stringify({ title: title, target: target }) });
  return { sent: recipients.length };
}

function adminStats(params) {
  requireAuth(params, ['admin']);
  var dr = readTab('Drivers');
  return {
    drivers: dr.length,
    pending: dr.filter(function (d) { return d.status === 'PENDING'; }).length,
    approved: dr.filter(function (d) { return d.status === 'APPROVED'; }).length,
    users: readTab('Users').length,
    rides: readTab('Rides').length
  };
}

/* ------------------------- Rides / negotiation ------------------------- */
function coord_(v, min, max) { var n = Number(v); return (isFinite(n) && n >= min && n <= max) ? n : ''; }

function createRide(payload) {
  var id = uid('ride');
  var km = Math.min(500, Math.max(0, Number(payload.km) || 0));
  var r = {
    id: id,
    passengerId: payload.passengerId || '', passengerName: payload.passengerName || 'Guest',
    passengerPhone: normPhone(payload.passengerPhone),
    driverId: payload.driverId || '', driverName: payload.driverName || '',
    from: payload.from || '', to: payload.to || '',
    fromLat: coord_(payload.fromLat, -90, 90), fromLng: coord_(payload.fromLng, -180, 180),
    toLat: coord_(payload.toLat, -90, 90), toLng: coord_(payload.toLng, -180, 180),
    km: km, etaMin: payload.etaMin || etaFor(km), rate: Number(payload.rate) || 12,
    fare: +(km * (Number(payload.rate) || 12)).toFixed(2),
    status: 'PENDING', mode: payload.mode || 'passenger', createdAt: now(), expiresAt: now() + REQUEST_TTL_MS,
    agreedRate: '', agreedAt: '', startAt: '', endAt: '', actualKm: '', finalFare: '',
    qrToken: uid('qr')
  };
  appendObj('Rides', r);
  appendObj('Events', { at: now(), kind: 'ride_created', phone: r.passengerPhone, rideId: id, data: JSON.stringify({ km: km, rate: r.rate }) });
  return r;
}
function newStartOtp_() { return String(Math.floor(100000 + Math.random() * 900000)); }
function etaFor(km) { return Math.max(3, Math.round((Number(km) || 0) / 20 * 60)); }

function rideAuthorized_(r, params) {
  var s = sessionOf(params);
  if (s && s.user) {
    if (s.user.role === 'admin') return true;
    if (String(s.phone || '') && String(s.phone) === String(r.passengerPhone || '')) return true;
    var dv = findRow('Drivers', 'userId', s.user.id);
    if (dv && String(dv.id) === String(r.driverId || '')) return true;
  }
  return !!params.qrToken && String(params.qrToken) === String(r.qrToken || '');
}

function publicRide_(r, params) {
  var out = {};
  Object.keys(r).forEach(function (k) { out[k] = r[k]; });
  if (!rideAuthorized_(r, params || {})) { delete out.startOtp; }
  return out;
}

function getRide(params) {
  var r = findRow('Rides', 'id', params.id);
  if (!r) throw new Error('Ride not found');
  var offers = readTab('Offers').filter(function (o) { return String(o.rideId) === String(r.id); });
  var driver = r.driverId ? findRow('Drivers', 'id', r.driverId) : null;
  return { ride: publicRide_(r, params), offers: offers, driver: driver };
}

function listOpenRides(params) {
  var s = requireAuth(params, ['driver', 'admin']);
  var dv = s.user ? findRow('Drivers', 'userId', s.user.id) : null;
  if (s.user.role !== 'admin' && (!dv || dv.status !== 'APPROVED')) throw new Error('Driver approval required');
  var t = now();
  return readTab('Rides').filter(function (r) {
    return r.status === 'PENDING' && (!r.expiresAt || Number(r.expiresAt) > t);
  }).sort(function (a, b) { return Number(b.createdAt || 0) - Number(a.createdAt || 0); }).slice(0, 50).map(function (r) {
    var out = {}; Object.keys(r).forEach(function (k) { out[k] = r[k]; }); delete out.startOtp; return out;
  });
}

function listRides(params) {
  var phone = normPhone(params.phone);
  var s = sessionOf(params);
  var rows = readTab('Rides');
  if (s && s.user && s.user.role === 'admin') { return rows; }
  if (s && s.user) {
    rows = rows.filter(function (r) {
      return String(r.passengerPhone) === String(s.phone) || String(r.driverId) === String((findRow('Drivers', 'userId', s.user.id) || {}).id);
    });
  } else if (phone) {
    rows = rows.filter(function (r) { return String(r.passengerPhone) === phone; });
  } else { throw new Error('Login required to list rides'); }
  return rows.map(function (r) { return publicRide_(r, params); });
}

function sendOffer(payload, params) {
  var s = sessionOf(params);
  var r = findRow('Rides', 'id', payload.rideId);
  if (!r) throw new Error('Ride not found');
  // One driver per ride: once agreed/started, only that driver (or the
  // passenger) may act — everyone else is told it was taken.
  if (['AGREED', 'IN_PROGRESS', 'COMPLETED', 'REJECTED'].indexOf(String(r.status || '').toUpperCase()) !== -1) {
    var myDrv0 = s ? findRow('Drivers', 'userId', s.user.id) : null;
    var isRideDriver = !!(myDrv0 && String(myDrv0.id) === String(r.driverId || ''));
    var isPassenger0 = !!(s && s.phone && String(s.phone) === String(r.passengerPhone || ''));
    if (!isRideDriver && !isPassenger0) throw new Error('This ride was just taken by another driver');
  }
  // Guests may negotiate if they hold the ride's QR token (passengers don't need to register).
  if (!s && String(payload.qrToken || '') !== String(r.qrToken || '')) throw new Error('Login or rescan the QR');
  var actor = s ? s.phone : (r.passengerPhone || 'guest');
  var role = s ? s.user.role : 'passenger';
  var kind = payload.kind || 'counter';
  if (kind === 'reject') {
    upsert('Rides', 'id', r.id, { status: 'REJECTED' });
    appendObj('Offers', { id: uid('of'), rideId: r.id, actor: actor, role: role, rate: payload.rate || r.rate, status: 'REJECTED', createdAt: now(), expiresAt: now() });
    appendObj('Events', { at: now(), kind: 'ride_rejected', phone: actor, rideId: r.id, data: '' });
    return { ride: findRow('Rides', 'id', r.id) };
  }
  if (kind === 'approve') {
    var agreed = Number(payload.rate || r.rate);
    var myDrv = s ? findRow('Drivers', 'userId', s.user.id) : null;
    upsert('Rides', 'id', r.id, { status: 'AGREED', agreedRate: agreed, agreedAt: now(), rate: agreed, fare: +(r.km * agreed).toFixed(2), startOtp: newStartOtp_(), startOtpAt: now(), driverId: (myDrv && myDrv.id) || r.driverId || '', driverName: (myDrv && myDrv.name) || r.driverName || '' });
    var all = readTab('Offers').filter(function (o) { return String(o.rideId) === String(r.id); });
    all.forEach(function (o) { upsert('Offers', 'id', o.id, { status: o.status === 'OPEN' ? 'CLOSED' : o.status }); });
    appendObj('Offers', { id: uid('of'), rideId: r.id, actor: actor, role: role, rate: agreed, status: 'ACCEPTED', createdAt: now(), expiresAt: now() });
    appendObj('Events', { at: now(), kind: 'ride_agreed', phone: actor, rideId: r.id, data: JSON.stringify({ rate: agreed }) });
    return { ride: findRow('Rides', 'id', r.id) };
  }
  if (kind === 'decline') {
    // Driver passes on this ride — the ride itself stays alive for other drivers.
    if (r.status !== 'PENDING') throw new Error('Ride already agreed — cancel instead of declining');
    var myDrv = s ? findRow('Drivers', 'userId', s.user.id) : null;
    if (myDrv && String(myDrv.id) === String(r.driverId || '')) {
      upsert('Rides', 'id', r.id, { driverId: '', driverName: '' });
    }
    appendObj('Offers', { id: uid('of'), rideId: r.id, actor: actor, role: role, rate: payload.rate || r.rate, status: 'DECLINED', createdAt: now(), expiresAt: now() });
    appendObj('Events', { at: now(), kind: 'ride_declined', phone: actor, rideId: r.id, data: '' });
    return { ride: findRow('Rides', 'id', r.id) };
  }
  // counter: unlimited rounds, 60s TTL
  var offer = {
    id: uid('of'), rideId: r.id, actor: actor, role: role,
    rate: Number(payload.rate) || r.rate, status: 'OPEN', createdAt: now(), expiresAt: now() + OFFER_TTL_MS
  };
  appendObj('Offers', offer);
  appendObj('Events', { at: now(), kind: 'offer_sent', phone: actor, rideId: r.id, data: JSON.stringify({ rate: offer.rate }) });
  return { ride: r, offer: offer };
}

function acceptOffer(payload, params) {
  var s = sessionOf(params);
  var o = findRow('Offers', 'id', payload.offerId);
  if (!o) throw new Error('Offer not found');
  var r = findRow('Rides', 'id', o.rideId);
  if (!r) throw new Error('Ride not found');
  if (!s && String(payload.qrToken || '') !== String(r.qrToken || '')) throw new Error('Login or rescan the QR');
  var actor = s ? s.phone : (r.passengerPhone || 'guest');
  upsert('Offers', 'id', o.id, { status: 'ACCEPTED' });
  upsert('Rides', 'id', r.id, { status: 'AGREED', agreedRate: o.rate, agreedAt: now(), rate: o.rate, fare: +(r.km * o.rate).toFixed(2), startOtp: newStartOtp_(), startOtpAt: now() });
  appendObj('Events', { at: now(), kind: 'offer_accepted', phone: actor, rideId: r.id, data: JSON.stringify({ rate: o.rate }) });
  return { ride: findRow('Rides', 'id', r.id) };
}

function startTrip(payload, params) {
  var s = requireAuth(params, ['driver', 'user', 'admin']);
  var r = findRow('Rides', 'id', payload.rideId);
  if (!r) throw new Error('Ride not found');
  if (r.status !== 'AGREED') throw new Error('Agree a rate before starting the trip');
  var otp = String(payload.otp || '').trim();
  var isPassenger = !!(r.passengerPhone && s.user && String(s.user.phone) === String(r.passengerPhone));
  if (r.startOtp && !isPassenger) {
    if (Number(r.startOtpAt) && now() - Number(r.startOtpAt) > 10 * 60 * 1000) throw new Error('OTP expired. Ask the passenger to approve again.');
    if (otp !== String(r.startOtp)) throw new Error('Wrong OTP. Ask the passenger for the code on their screen.');
  }
  upsert('Rides', 'id', r.id, { status: 'IN_PROGRESS', startAt: now(), startOtp: '', driverId: r.driverId || (findRow('Drivers', 'userId', s.user.id) || {}).id || '' });
  appendObj('Events', { at: now(), kind: 'trip_start', phone: s.phone, rideId: r.id, data: '' });
  return findRow('Rides', 'id', r.id);
}

// Passenger side: show the start OTP (only with the ride's QR token).
function getStartOtp(params) {
  var r = findRow('Rides', 'id', params.rideId || '');
  if (!r) throw new Error('Ride not found');
  if (String(params.qrToken || '') !== String(r.qrToken || '')) throw new Error('Invalid request link');
  return { otp: r.startOtp || '', expiresAt: (Number(r.startOtpAt) || 0) + 10 * 60 * 1000, status: r.status };
}

function endTrip(payload, params) {
  var s = requireAuth(params, ['driver', 'user', 'admin']);
  var r = findRow('Rides', 'id', payload.rideId);
  if (!r) throw new Error('Ride not found');
  if (r.status === 'COMPLETED') return { ride: publicRide_(r, params), fare: r.finalFare || '', alreadyEnded: true };
  var km = Number(payload.km || r.actualKm || r.km) || 0;
  var rate = Number(r.agreedRate || r.rate) || 0;
  var fare = +(km * rate).toFixed(2);
  upsert('Rides', 'id', r.id, { status: 'COMPLETED', endAt: now(), actualKm: km, finalFare: fare });
  appendObj('Trips', {
    id: uid('trip'), rideId: r.id, driverId: r.driverId, passengerId: r.passengerId,
    agreedRate: rate, startAt: r.startAt, endAt: now(), actualKm: km, finalFare: fare, status: 'COMPLETED'
  });
  appendObj('Events', { at: now(), kind: 'trip_end', phone: s.phone, rideId: r.id, data: JSON.stringify({ km: km, fare: fare }) });
  return { ride: findRow('Rides', 'id', r.id), fare: fare };
}

function saveLocation(payload, params) {
  var s = sessionOf(params);
  var driverId = '';
  if (s && s.user) {
    if (s.user.role !== 'admin' && s.user.role !== 'driver') throw new Error('Driver login required');
    driverId = (findRow('Drivers', 'userId', s.user.id) || {}).id || '';
  } else {
    var r = findRow('Rides', 'id', payload.rideId || '');
    if (!r || !payload.qrToken || String(payload.qrToken) !== String(r.qrToken || '')) throw new Error('Driver login or valid ride QR required');
  }
  appendObj('LocationPings', {
    rideId: payload.rideId || '', driverId: driverId,
    lat: Number(payload.lat) || 0, lng: Number(payload.lng) || 0,
    ts: payload.ts || now()
  });
  return { ok: true };
}
function getLocations(params) {
  return readTab('LocationPings').filter(function (p) { return String(p.rideId) === String(params.rideId); }).slice(-40);
}

function deleteRowsWhere_(name, field, value) {
  var sh = ensureSheet(name);
  var vals = sh.getDataRange().getValues();
  if (!vals.length) return 0;
  var h = vals[0].map(function (x) { return String(x); });
  var col = h.indexOf(field);
  if (col < 0) return 0;
  var n = 0;
  for (var i = vals.length - 1; i >= 1; i--) {
    if (String(vals[i][col]) === String(value)) { sh.deleteRow(i + 1); n++; }
  }
  return n;
}

function deleteRide(payload, params) {
  var r = findRow('Rides', 'id', payload.rideId || '');
  if (!r) return { deleted: false, reason: 'not found' };
  var s = sessionOf(params);
  var ok = false;
  if (s && s.user) {
    var dv = findRow('Drivers', 'userId', s.user.id);
    ok = s.user.role === 'admin'
      || (String(s.phone || '') !== '' && String(s.phone) === String(r.passengerPhone || ''))
      || !!(dv && String(dv.id) === String(r.driverId || ''));
  }
  if (!ok && payload.qrToken && String(payload.qrToken) === String(r.qrToken || '')) ok = true;
  if (!ok) throw new Error('Only the passenger, driver or admin can delete this ride');
  deleteRowsWhere_('Offers', 'rideId', r.id);
  deleteRowsWhere_('LocationPings', 'rideId', r.id);
  deleteRowsWhere_('Rides', 'id', r.id);
  appendObj('Events', { at: now(), kind: 'ride_deleted', phone: s ? s.phone : '', rideId: r.id, data: '' });
  return { deleted: true, rideId: r.id };
}

// HTML receipt by email (driver photo + fare breakdown, branded template).
function emailReceipt(payload, params) {
  var to = normEmail(payload.email || '');
  if (!isEmail(to)) throw new Error('Enter a valid email for the receipt');
  var r = findRow('Rides', 'id', payload.rideId || '');
  var s = sessionOf(params);
  var authorized = !!s;
  if (!authorized && r && payload.qrToken && String(payload.qrToken) === String(r.qrToken || '')) authorized = true;
  if (!authorized) throw new Error('Sign in or open the shared ride link to email this receipt');
  var money2 = function (n) { return Number(n || 0).toFixed(2); };
  var photo = payload.photoUrl ? '<img src="https://drive.google.com/thumbnail?id=' + (String(payload.photoUrl).match(/[-\w]{25,}/) || [''])[0] + '&sz=w300" width="72" height="72" alt="" style="border-radius:50%;object-fit:cover" />' : '';
  var inner = '<p style="margin:0 0 12px;font-size:14px;color:#3d4d49">Thanks for riding with MetrePi. Here is your trip receipt.</p>'
    + (photo ? '<p style="margin:0 0 10px">' + photo + '</p>' : '')
    + '<table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;font-size:14px">'
    + '<tr><td style="padding:7px 0;color:#5f716c">Driver</td><td style="padding:7px 0;text-align:right"><b>' + (payload.driverName || '—') + '</b></td></tr>'
    + '<tr><td style="padding:7px 0;color:#5f716c">Vehicle</td><td style="padding:7px 0;text-align:right"><b>' + (payload.vehicleNo || '') + (payload.licenceNo ? ' · ' + payload.licenceNo : '') + '</b></td></tr>'
    + '<tr><td style="padding:7px 0;color:#5f716c">Route</td><td style="padding:7px 0;text-align:right"><b>' + (payload.from || '') + ' → ' + (payload.to || '') + '</b></td></tr>'
    + '<tr><td style="padding:7px 0;color:#5f716c">Distance</td><td style="padding:7px 0;text-align:right"><b>' + money2(payload.km) + ' km</b></td></tr>'
    + '<tr><td style="padding:7px 0;color:#5f716c">Fare</td><td style="padding:7px 0;text-align:right">Base ₹' + money2(payload.baseFare) + ' + ' + money2(payload.km) + ' km × ₹' + money2(payload.rate) + (Number(payload.nightSurcharge || 0) ? ' + night ₹' + money2(payload.nightSurcharge) : '') + '</td></tr>'
    + '<tr><td style="padding:10px 0;color:#0f6b5c;font-weight:900;font-size:16px">Total paid to driver</td><td style="padding:10px 0;text-align:right;color:#0f6b5c;font-weight:900;font-size:16px">₹' + money2(payload.total) + '</td></tr>'
    + (payload.rating ? '<tr><td style="padding:7px 0;color:#5f716c">Your rating</td><td style="padding:7px 0;text-align:right"><b>' + payload.rating + ' / 5</b></td></tr>' : '')
    + '</table>'
    + '<p style="margin:12px 0 0;font-size:12px;color:#8fa8a0">Trip ' + (payload.tripId || (r ? r.id : '')) + ' · Paid directly to the driver (cash/UPI) · MetrePi never holds money.</p>';
  var sent = sendMail_(to, 'MetrePi receipt — trip ' + (payload.tripId || '') , 'MetrePi trip receipt. Total paid to driver: Rs ' + money2(payload.total) + '. Trip ' + (payload.tripId || ''), emailLayout_('Trip receipt', inner));
  if (!sent) throw new Error('Could not send email right now. Try the PDF download instead.');
  appendObj('Events', { at: now(), kind: 'receipt_emailed', phone: s ? s.phone : '', rideId: payload.rideId || '', data: JSON.stringify({ to: to }) });
  return { sent: true, email: to };
}

function upiLink(params) {
  var pa = params.payee || '';
  var am = params.amount || '';
  var q = 'upi://pay?pa=' + encodeURIComponent(pa) + '&pn=' + encodeURIComponent(params.name || 'Driver') +
          (am ? '&am=' + encodeURIComponent(am) : '') + '&cu=INR&tn=' + encodeURIComponent(params.note || 'MetrePi ride');
  return { upi: q };
}

/* ------------------------- TGSRC (Hyderabad/Telangana) bus proxy ------------------------- */

var TGSRC_REST = 'https://api.reclaim.city/transit/v1';
var TGSRC_MAP = 'https://maps.reclaim.city/tgsrtc';

function tgsrtcFetch(path, query) {
  var u = TGSRC_REST + path + '?system=tgsrtc';
  Object.keys(query || {}).forEach(function (k) {
    if (query[k] !== undefined && query[k] !== null && query[k] !== '') u += '&' + k + '=' + encodeURIComponent(query[k]);
  });
  var r = UrlFetchApp.fetch(u, { muteHttpExceptions: true });
  if (r.getResponseCode() !== 200) throw new Error('TGSRC API returned ' + r.getResponseCode());
  return JSON.parse(r.getContentText());
}

function tgsrtcStops(params) {
  var q = params.q || '';
  var lat = Number(params.lat || '');
  var lon = Number(params.lon || '');
  var limit = Number(params.limit || 20);
  if (!q && (!lat || !lon)) throw new Error('Provide q (stop name) or lat+lon');
  return tgsrtcFetch('/stops', { q: q, lat: lat || undefined, lon: lon || undefined, limit: limit });
}

function tgsrtcDepartures(params) {
  var stop = params.stop || '';
  if (!stop) throw new Error('Provide stop (name, id, or lat,lon)');
  return tgsrtcFetch('/departures', { stop: stop, time: params.time || undefined, window_min: params.window_min || undefined, route: params.route || undefined, to: params.to || undefined, limit: params.limit || undefined });
}

function tgsrtcPlan(params) {
  var from = params.from || '';
  var to = params.to || '';
  if (!from || !to) throw new Error('Provide from and to');
  return tgsrtcFetch('/plan', { from: from, to: to, time: params.time || undefined, arrive_by: params.arrive_by || undefined, max: params.max || undefined });
}

function tgsrtcRoute(params) {
  var route = params.route || '';
  if (!route) throw new Error('Provide route number');
  return tgsrtcFetch('/route', { route: route, stop: params.stop || undefined, limit_stops: params.limit_stops || undefined });
}

function tgsrtcBuses(params) {
  var bus = params.bus || '';
  var route = params.route || '';
  var lat = Number(params.lat || '');
  var lon = Number(params.lon || '');
  if (!bus && !route && (!lat || !lon)) throw new Error('Provide bus id, route, or lat+lon');
  return tgsrtcFetch('/buses', { bus: bus || undefined, route: route || undefined, lat: lat || undefined, lon: lon || undefined, radius_m: params.radius_m || 2000, limit: params.limit || 50 });
}

function tgsrtcAlerts(params) {
  var city = params.city || 'hyderabad';
  var kind = params.kind || 'alerts';
  var lat = Number(params.lat || '');
  var lon = Number(params.lon || '');
  var limit = Number(params.limit || 20);
  return tgsrtcFetch('/alerts', { city: city || undefined, kind: kind, lat: lat || undefined, lon: lon || undefined, limit: limit });
}

function tgsrtcLiveVehicles() {
  var r = UrlFetchApp.fetch(TGSRC_MAP + '/live/vehicles.json', { muteHttpExceptions: true });
  if (r.getResponseCode() !== 200) throw new Error('TGSRC live vehicles returned ' + r.getResponseCode());
  return JSON.parse(r.getContentText());
}

function tgsrtcVehicleInfo() {
  var r = UrlFetchApp.fetch(TGSRC_MAP + '/rt/vehicles_info.json', { muteHttpExceptions: true });
  if (r.getResponseCode() !== 200) throw new Error('TGSRC vehicles info returned ' + r.getResponseCode());
  return JSON.parse(r.getContentText());
}

function tgsrtcFeedHealth() {
  var r = UrlFetchApp.fetch(TGSRC_MAP + '/rt/status.json', { muteHttpExceptions: true });
  if (r.getResponseCode() !== 200) throw new Error('TGSRC feed health returned ' + r.getResponseCode());
  return JSON.parse(r.getContentText());
}

/* ------------------------- HTTP route table ------------------------- */

/* ------------------------- HTTP ------------------------- */
// Payload can also arrive as a `data` query parameter (JSON). Browsers may drop
// POST bodies across the Apps Script redirect in some environments, which made
// every write arrive empty ("Enter email or phone number", invalid email…).
// Clients now send small payloads via GET `data=`; large ones still use POST.
function payloadFrom_(params) {
  var payload = {};
  try {
    if (params.data) payload = JSON.parse(String(params.data));
    if (!params.action && payload.action) params.action = payload.action;
    if (!params.token && payload.token) params.token = payload.token;
  } catch (err) {}
  return payload;
}

function doGet(e) {
  var params = (e && e.parameter) || {};
  return handle(params, payloadFrom_(params));
}
function doPost(e) {
  var params = (e && e.parameter) || {};
  var payload = {};
  try {
    if (e && e.postData && e.postData.contents) payload = JSON.parse(e.postData.contents);
    if (!params.action && payload.action) params.action = payload.action;
    if (!params.token && payload.token) params.token = payload.token;
  } catch (err) {}
  if (!Object.keys(payload).length) payload = payloadFrom_(params);
  return handle(params, payload);
}

// Compatibility shim: the editor (or an old trigger) may still point at the
// default `myFunction`, which shows "Attempted to execute myFunction, but it
// was deleted." This harmless health check keeps that reference working.
// Run setupAll() once instead for real setup.
function myFunction() {
  return { ok: true, now: now(), app: 'MetrePi' };
}

function handle(params, payload) {
  payload = payload || {};
  var action = params.action || payload.action || 'ping';
  try {
    var data = route(action, payload, params);
    return out({ ok: true, data: data });
  } catch (err) {
    return out({ ok: false, error: String(err && err.message ? err.message : err) });
  }
}
function out(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

function route(action, p, params) {
  switch (action) {
    case 'ping': return { ok: true, now: now(), app: 'MetrePi' };
    case 'getConfig': return CONFIG;
    case 'setupAll': return setupAll();
    case 'appendEvent':
      var s = sessionOf(params);
      appendObj('Events', { at: now(), kind: p.kind || 'event', phone: s ? s.phone : (p.phone || ''), rideId: p.rideId || '', data: p.data || JSON.stringify(p) });
      return { ok: true };

    case 'sendOtp': return sendOtp(p);
    case 'verifyOtp': return verifyOtp(p);
    case 'registerWithOtp': return registerWithOtp(p);
    case 'loginWithPin': return loginWithPin(p);
    case 'loginWithOtp': return verifyOtp(p);
    case 'me': {
      var m = requireAuth(params);
      var drv = findRow('Drivers', 'userId', m.user.id);
      var usr = m.user;
      if (drv) {
        // Driver record is the source of truth for role/status so approvals
        // reflect everywhere immediately, even if an old Users row is stale.
        usr = Object.assign({}, usr, { role: 'driver', status: drv.status || usr.status, preferredRate: drv.preferredRate || usr.preferredRate });
      }
      return { user: usr, driver: drv };
    }
    case 'registerUser': return registerUser(p, params);
    case 'registerDriver': return registerDriver(p, params);
    case 'uploadFile': requireAuth(params, ['driver', 'user', 'admin']); return uploadFile(p);
    case 'adminListDrivers': return adminListDrivers(params);
    case 'listDrivers': return readTab('Drivers').filter(function(d){ return d.status==='APPROVED'; });
    case 'adminApprove': return adminApprove(p, params);
    case 'getPublicDriver': return getPublicDriver(params);
    case 'adminStats': return adminStats(params);
    case 'adminNotify': return adminNotify(p, params);
    case 'sendMessage': return sendMessage(p, params);
    case 'listMessages': return listMessages(params);
    case 'listNotifications': return listNotifications(params);
    case 'listOpenRides': return listOpenRides(params);
    case 'savePresence': return savePresence(p, params);
    case 'listPresence': return listPresence(params);
    case 'saveCrowdReport': return saveCrowdReport(p, params);
    case 'listCrowdReports': return listCrowdReports(params);
    case 'listServices': return listServices(params);
    case 'saveService': return saveService(p, params);
    case 'deleteService': return deleteService(p, params);
    case 'listServiceMessages': return listServiceMessages(params);
    case 'sendServiceMessage': return sendServiceMessage(p, params);
    case 'createServiceBooking': return createServiceBooking(p, params);
    case 'listServiceBookings': return listServiceBookings(params);
    case 'updateServiceBooking': return updateServiceBooking(p, params);
    case 'pingDriver': return pingDriver(p, params);
    case 'emailReceipt': return emailReceipt(p, params);

    case 'createRide': return createRide(p);
    case 'getRide': return getRide(params);
    case 'listRides': return listRides(params);
    case 'sendOffer': return sendOffer(p, params);
    case 'acceptOffer': return acceptOffer(p, params);
    case 'getRideOffers': return readTab('Offers').filter(function (o) { return String(o.rideId) === String(params.rideId); });
    case 'startTrip': return startTrip(p, params);
    case 'getStartOtp': return getStartOtp(params);
    case 'endTrip': return endTrip(p, params);
    case 'deleteRide': return deleteRide(p, params);
    case 'saveLocation': return saveLocation(p, params);
    case 'getLocations': return getLocations(params);
    case 'upiLink': return upiLink(params);

    /* TGSRC (Hyderabad/Telangana) bus proxy — read-only, no key */
    case 'tgsrtc_stops': return tgsrtcStops(params);
    case 'tgsrtc_departures': return tgsrtcDepartures(params);
    case 'tgsrtc_plan': return tgsrtcPlan(params);
    case 'tgsrtc_route': return tgsrtcRoute(params);
    case 'tgsrtc_buses': return tgsrtcBuses(params);
    case 'tgsrtc_alerts': return tgsrtcAlerts(params);
    case 'tgsrtc_live_vehicles': return tgsrtcLiveVehicles();
    case 'tgsrtc_vehicle_info': return tgsrtcVehicleInfo();
    case 'tgsrtc_feed_health': return tgsrtcFeedHealth();

    default: throw new Error('Unknown action: ' + action);
  }
}
