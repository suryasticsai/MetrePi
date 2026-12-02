# MetrePi — Google Sheets + Apps Script backend

The app works locally with no backend (trips, settings and profile are stored in `localStorage`).
To sync data to a Google Sheet, connect the `code.gs` Web App below.

## 1. Create the Sheet

1. Create a Google Sheet, e.g. **MetrePi Data**.
2. In the Sheet: **Extensions → Apps Script**.
3. Replace the contents of `Code.gs` with the contents of `code.gs` from this repo.
4. Save the project.

## 2. Create the tabs

1. In Apps Script, choose `setupSheets` from the function dropdown and click **Run**.
2. Authorize when asked. This creates tabs: Events, Profiles, Rides, Offers, Trips, LocationPings, SOS, Disputes.

## 3. Deploy as a Web App

1. Click **Deploy → New deployment**.
2. Choose type **Web app**.
3. Set:
   - **Execute as:** Me
   - **Who has access:** Anyone
4. Click **Deploy**, authorize, and copy the **Web app URL** (ends in `/exec`).

> Change this deployment after editing `code.gs`: Deploy → Manage deployments → edit (pencil) → version **New version** → Deploy.

## 4. Connect the app

1. Open the app: https://suryasticsai.github.io/MetrePi/
2. Go to **Settings → Backend (Google Sheets)**.
3. Paste the Web app URL into **Apps Script Web App URL** and tap **Save URL**.
4. Tap **Test connection** — you should see "Backend OK ✅".

Now trips and events sync to your Sheet. Trips are appended on end; "Sync rides" pulls Sheet rows back into the app.

## 5. What each action stores

| Tab | Written when |
|---|---|
| Events | ride requested, driver joined, QR scanned, counter, trip start/end, SOS, dispute |
| Profiles | Settings → Save profile, or Sync profile |
| Rides | each completed trip (also kept locally) |
| Trips | `saveTrip` action (available for a fuller trip record) |
| Offers | `saveOffer` action (per negotiation round) |
| LocationPings | `saveLocation` action (needs real GPS later) |
| SOS / Disputes | corresponding ride buttons |

## 6. Notes / limits

- The Apps Script Web App is public by design (GitHub Pages is a public site). Do not put secrets or personal data you don't want exposed in these sheets.
- Apps Script quotas apply. Sheet rows are a demo data store, not a production database — the PRD's PostGIS/Redis plan is still the target for scale.
- Distance is still a dummy value computed from the To text. A real OSRM/Google route call comes later.
- Camera QR scanning needs HTTPS (GitHub Pages is HTTPS) and browser permission.
- UPI deep link needs a payee UPI ID in Settings → Profile fields.
