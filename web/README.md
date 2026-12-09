# MetrePi `web/` — serverless static app

A **fully static, no-backend** MetrePi build (Vite + React + TypeScript, pnpm), deployed to GitHub Pages at
**https://suryasticsai.github.io/MetrePi/metrepi/** by `../.github/workflows/deploy-pages.yml`.

Accounts (email OTP + PIN), bottom navigation, home dashboard, driver KYC with admin approval, and chat are in the React app; the backend URL is injected from the `METREPI_BACKEND_URL` GitHub variable.

This app is **added alongside** the original root prototype + `app/` no-build app; nothing original is removed.

## What it does

Per-km fare negotiation for auto-rickshaw commuters. No commission. Cash/UPI direct. Passenger + driver roles.

- **Route + distance:** public **OSRM** road routing + **OpenStreetMap Nominatim** geocoding + **Leaflet** maps (no key); straight-line ×1.3 fallback.
- **Negotiation:** exact README state machine (REQUESTED→QR_GENERATED→DRIVER_JOINED→OFFERED↔COUNTERED→AGREED→IN_PROGRESS→COMPLETED; max **3 rounds**; **60s**/offer; rate **clamped**; **EXPIRED/CANCELLED**) as pure tested TS (`src/lib/negotiation.ts`).
- **Single-use QR:** 5-min TTL; client-side QR; **camera scan (jsQR)** + shareable `#trip=` link; random token, never phone/reg.
- **Realtime:** **PeerJS** P2P for counter-offers + live GPS + start/end/SOS; random trip-scoped peer id; graceful fallback.
- **Fare:** `base + km × agreed_rate + night_surcharge`, identical both sides; configurable clamp (`src/lib/fare.ts`).
- **Payment:** UPI deep link `upi://pay`, cash; MetrePi never holds/transfers/processes money.
- **Safety:** SOS → **112** + emergency contact + trip-share link.
- **Driver:** profile + KYC *capture* (verification needs the production backend).
- **Chat:** named left/right message bubbles between passenger and driver over the same PeerJS channel.
- **Progress stepper:** Request → QR → Driver → Offer → Agreed → Trip → Done.
- **PWA:** installable manifest + light service worker (app-shell cache; network-first; cross-origin APIs not cached). Trip history in localStorage.

## Run

```bash
cd web
pnpm install
pnpm dev      # http://localhost:5173
pnpm test     # vitest: fare, negotiation, geo, QR, …
pnpm build    # -> dist/
pnpm preview
```

Deploy: nothing extra — pushed to `main`, the Pages workflow builds `web/` → `_site/metrepi`.
Base path is relative (`./`), so it works under `/MetrePi/metrepi/`.

## Honest limits of a static github.io host

- **No server-verified distance, no server-authoritative negotiation, no persistence/auth.** Distance is a third-party
  routing API; negotiation is mirrored client-side over P2P. The hardened backend in the project README
  (NestJS + PostgreSQL/PostGIS + Redis + OSRM + JWT + KYC + rate limiting + LiveKit/TURN + WebSocket fallback)
  is the production path, not possible on pure github.io.
- **PeerJS P2P needs reachable broker + working data channel.** Most Indian mobile networks are **CGNAT**; direct P2P
  often fails → production needs **TURN relay** + WebSocket fallback. App degrades to shareable-link + single-device demo.
- **OSM/Nominatim/OSRM public services** have usage policies; self-host for production.
- **Not legal advice.** Auto fares are regulated in many Indian states; MetrePi is a fare-agreement & distance-estimation
  tool, not a fare-setting service. See project README *Legal & Compliance*.
