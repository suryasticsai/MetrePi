# MetrePi real app — setup

The demo at the repo root is untouched. This folder (`app/`) is the working app:
accounts, OTP login, driver KYC with admin approval, Google Drive document uploads,
shareable QR links, negotiation, and live GPS tracking.

## 1. Create the backend

1. Create a Google Sheet named **MetrePi Real App**.
2. In the Sheet: **Extensions → Apps Script**.
3. Replace `Code.gs` with the contents of `app/code.gs` in this repo.
4. Near the top, set `ADMIN_EMAILS` to your admin email, e.g. `['you@example.com']`. (`ADMIN_PHONES` is legacy.)
5. Save. Run function `setupAll` once and authorize. This creates all tabs and a
   **MetrePi KYC** folder in your Google Drive for driver documents.
6. **Deploy → New deployment → Web app**:
   - Execute as: **Me**
   - Who has access: **Anyone**
7. Copy the Web App URL (ends in `/exec`).

After editing `code.gs` later: Deploy → Manage deployments → edit → **New version** → Deploy.

## 2. Connect the app

The Apps Script URL is NOT shown on any UI. It is injected at build time from a GitHub
repo variable by `.github/workflows/deploy-pages.yml`.

1. GitHub repo → Settings → Secrets and variables → Actions → Variables → New repository variable.
2. Name: `METREPI_BACKEND_URL`. Value: your Apps Script `/exec` URL.
3. Re-run the **Deploy GitHub Pages** workflow. The build writes `app/config.js` with
   `window.MP_BACKEND_URL`; end users and drivers never see it. There is no editable URL field.
4. In the app, **Settings → Google Sheets backend → Test connection** shows connected/not.

Pages source must be **GitHub Actions** (not legacy branch). The workflow sets it.
The **App URL used inside QR codes** defaults to the app page URL. Change it in Settings
only if you host the app elsewhere.

## 3. Accounts

- **Passenger:** login with registered email + OTP is enough for ride history. OTP is sent to your email. Sharing a QR does not
  require registration. Guest requests work: create a ride without logging in.
- **Driver:** login, then **Account → Driver registration**. Provide name, vehicle number,
  model, type, licence number, ID proof type/number, optional regular route, preferred ₹/km,
  and upload photo, licence scan, ID scan and vehicle photo. Status becomes **PENDING**.
- **Admin:** log in with the email in `ADMIN_EMAILS`. In **Admin**, approve or reject
  drivers and open their uploaded documents from the list.

OTP is emailed to the registered address. With `OTP_EXPOSE_CODE=true` the code is also returned in the response for testing; set it `false` in production.

## 4. QR sharing and details in the URL

- **Passenger → driver:** Map → set pickup/drop (search or map tap) → create request.
  The generated QR contains a link with all details encoded in the URL:
  `#/invite?d=...` (from, to, distance, rate, ETA, fare, expiry, request id).
  The driver scans it and sees a countdown, From/To, distance, preferred ₹/km,
  time estimate, and total estimate with **Approve / Negotiate / Reject**.
- **Driver → passenger:** an approved driver's Profile shows a driver QR with
  `#/driver?d=...`. Masked phone and vehicle are hidden until the driver is approved;
  after approval the passenger can see vehicle number, licence, ID proof and regular route.
- You can also paste a shared link into **Scan QR → Or paste a shared link**.

Negotiation has **no round limit**. Each counter starts a 60-second timer. Either side can
approve the latest offer. Reject ends the request.

## 5. Map and live tracking

- **Map:** search a place via OpenStreetMap Nominatim, or tap the map to set pickup/drop.
  The app reverse-geocodes tapped points and draws a route line. "Use my location" is available.
- **Live ride:** once a trip starts, an approved driver's device streams GPS pings to
  `LocationPings` (every 5 seconds). The passenger's Live ride screen polls the latest
  position and shows the vehicle marker on a Leaflet map. SOS is logged to `Events`.

Camera and GPS require HTTPS (GitHub Pages is HTTPS) and browser permission.

## 6. Data map

| Sheet tab | Contents |
|---|---|
| Users | phone, name, role (user/driver/admin), status, rate, UPI |
| Drivers | vehicle, licence, ID proof, route, Drive file IDs + URLs, approval status |
| EmailOTP / Sessions | one-time email codes and login tokens |
| Rides | requests, status, distance, agreed rate, fare, timing |
| Offers | every counter offer with 60 s expiry |
| Trips / LocationPings | completed trips and GPS trail |
| Events / SOS / Disputes | audit trail and safety actions |

## 7. Prototype limits

- OTP codes are emailed; `OTP_EXPOSE_CODE=true` also returns them in responses; tokens are bearer tokens in localStorage; the Web App
  is public. Harden with `OTP_EXPOSE_CODE=false`, verified sender domain, server secrets and short-lived tokens before production.
- Distance is straight-line from the two map points, not road distance. OSRM can be added later.
- Nominatim is rate-limited; use a paid geocoder for heavy traffic.
- Apps Script quotas apply; this is a prototype data store, not a production database.
