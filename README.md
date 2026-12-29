<p align="center">
  <img src="./metrepi-logo.png?v=b95b9200" alt="MetrePi logo" width="190" />
</p>

<h1 align="center">✨ MetrePi ✨</h1>

<p align="center"><em>The meter is a suggestion. The fare is a commitment.</em></p>

<p align="center">
  <strong>Agree your ₹/km before the wheels turn — then ride with proof.</strong>
</p>

<p align="center">
  Real road distance &nbsp;·&nbsp; Live GPS &nbsp;·&nbsp; Start-OTP handshake &nbsp;·&nbsp; Zero commission &nbsp;·&nbsp; Cash / UPI direct
</p>

<p align="center">
  <a href="https://suryasticsai.github.io/MetrePi/metrepi/"><img src="https://img.shields.io/badge/▶%20OPEN%20THE%20WEB%20APP-0b6b3a?style=for-the-badge&logo=react&logoColor=white" alt="Open the web app" /></a>
  <a href="https://suryasticsai.github.io/MetrePi/metrepi/#transit"><img src="https://img.shields.io/badge/🚌%20TGSRTC%20TRANSIT-Hyderabad-blue?style=for-the-badge&logo=bus" alt="TGSRTC Transit" /></a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/status-working%20prototype-brightgreen" alt="Status" />
  <img src="https://img.shields.io/badge/commission-0%25-success" alt="Zero commission" />
  <img src="https://img.shields.io/badge/platform-Web%20%2F%20PWA-blue" alt="Platform" />
  <img src="https://img.shields.io/badge/license-MIT-green" alt="License" />
  <img src="https://img.shields.io/badge/made%20for-Indian%20commutes-ff9933" alt="Made for Indian commutes" />
</p>

---

## 🌆 Picture this...

> *7:42 PM. College gate. The last bus left nine minutes ago. An auto pulls up.*
>
> *"Meter?" — a shrug. "₹15/km?" — a pause. Until now, the fare was decided by memory, mood and bargaining stamina.*

**MetrePi turns that shrug into a handshake:**

```text
📍 You pick pickup → drop        (shortest real road route, measured by OSRM)
💰 You set your ₹/km            (slider, honest band, no surge theatre)
🔳 QR appears                   (any phone camera can open it — no app needed)
🚗 Driver scans, counters back  (live, in chat, with names attached)
🤝 You both agree               (a 6-digit start OTP seals it)
🛰️ Wheels roll                  (live GPS on the map, SOS one tap away)
🧾 Fare = km × agreed rate      (same number on both phones, pay direct)
```

**No commission. No lock-in. No "sir, meter spoiled hai."**

---

## 🎬 A ride, in 60 seconds

| Step | You (passenger) | Driver |
|:----:|---|---|
| **1 · Route** | Search places or tap the map — shortest route drawn instantly | — |
| **2 · Rate** | Dial in ₹/km with the big friendly slider | Sees your offer + distance + ETA |
| **3 · QR** | One QR / one link — shareable anywhere | Scans with *any* camera |
| **4 · Haggle, nicely** | Approve, counter or reject — live, in chat | Same, with vehicle + KYC on display |
| **5 · OTP** | Your screen shows a 6-digit code | Enters it → trip starts 🔓 |
| **6 · Ride** | Track live GPS, share with family, SOS anytime | GPS streams automatically 🚦 |
| **7 · Done** | Fare breakdown, pay cash/UPI, ⭐ rate the driver | Keeps 100% of the fare 💸 |

---

## 🃏 Three doors, one home

| | 🛺 Static demo | 🚀 Real app `/app/` | ⚛️ Web app `/metrepi/` |
|---|---|---|---|
| **Open** | [Live demo](https://suryasticsai.github.io/MetrePi/) | [Live app](https://suryasticsai.github.io/MetrePi/app/) | [Live PWA](https://suryasticsai.github.io/MetrePi/metrepi/) |
| **Backend** | None — browser only | Sheets + Drive | Sheets sync **+** PeerJS fallback |
| **Superpower** | Zero setup, instant | Accounts, KYC, admin | Everything, beautifully |
| **Stack** | HTML/CSS/JS | HTML/CSS/JS | React · TypeScript · Vite |

> *One push to `main` deploys all three. The backend URL is injected from a GitHub variable at build time — it never appears on any screen, for passengers or drivers.*

---

## 🌟 Feature constellation

### 🧍 Passenger

- 🗺️ **Shortest-route maps** — Leaflet + OSRM alternatives, tap/long-press pickup & drop, recenter
- 💰 **Your price, editable everywhere** — Home & Settings slider, saved to your account when signed in
- 🔳 **QRs that travel** — ride invites & driver profiles open from an external camera, carrying coords, rate, distance, ETA/fare, expiry and ride/token IDs
- 💬 **Negotiation you can watch** — offers, counters, approvals and refusals land in chat with sender name + role
- 🔑 **Start OTP** — minted for your ride, shown only to you, entered by the driver
- 🛰️ **Live trip** — driver GPS on the map, fare breakdown, UPI deep link, receipt sharing
- 🆘 **SOS built-in** — 112 call + emergency-contact alert with your trip link
- ⭐ **Rate your driver** — required after every trip

### 🚗 Driver

- 📷 Scan a passenger QR (or open waiting requests) and negotiate live
- 🪪 **KYC that respects privacy** — documents uploaded to Drive per-slot (Add / View / Change), public only *after* admin approval
- 🏷️ **Your driver QR** — passengers scan to see vehicle, documents and your ₹/km
- 📡 **GPS on, always on** — mandatory live location during the ride, synced to the passenger
- 🔐 Email-OTP signup + 4-digit PIN, Passenger / Driver / **Both** modes

### 🛡️ Admin & everyone

- 📋 Approvals queue with document thumbnails, fleet & ride stats, full request oversight
- 📣 Notifications to **all / users / drivers** — delivered to the in-app bell (top-right, badge count and all)
- 🔔 Local ride alerts too: counter-offers, agreements, SOS confirmations
- 💌 OTPs by email only — never flashed on screen, never by SMS
- 🌗 Matte minimal UI, dark mode, installable PWA, refresh buttons everywhere data moves

### 🚌 Transit, maps & travel planner (Hyderabad / Telangana TGSRTC)

- 📍 **Live blue pin** for your own position and recenter/locate controls on every map, with map data sources tucked behind the (i) button instead of Leaflet's attribution
- 🗺️ **GPS-first live map** — buses around *you* (not a fixed city centre), streets / warm / clean / dark / **satellite** map styles, layer toggles (buses, stops, parked), place search and a **Near me** reset
- 🚍 **Moving bus pins** — top-view buses that glide between GPS fixes, rotate to their heading, carry the **route number** (or the **𑣲pi** mark when the route is unknown) and are coloured by crowd-reported occupancy
- 🙋 **Tap a bus for a popup tile** (Home or Transit) with an **Edit** tag opening the editor — bus number with route dropdown, vehicle plate, route endpoints, bus type (Ordinary / Metro Express / Metro Deluxe / Other), current station with distance from you, capacity with last-update time and vote count, GPS age and speed, open-in-map, follow and isolate
- 🔢 **Route type-ahead** — type `8` and pick from `8, 8A, 8B, 80…`; the catalogue grows from every stop, plan and tracked route
- 🧭 **Smart search** — one box for `8A live`, `buses near Uppal`, `stops near Charminar`, `from Charminar to Uppal`
- 🧳 **Multi-leg travel planner** — via points, leave-now / arrive-by, transfers, per-leg booking shortcuts and a **Bus / Auto / Both** recommendation with reasons
- 👥 **Crowd-sourced bus data** — passengers suggest missing route numbers and vote how full a bus is; reports are **reputation-weighted**, scored with an agreement percentile, expire when the bus moves, and sync through the backend
- 🔔 **Bus reminders** — a notification when a watched bus is 500 m / 1 km / 2 km away
- 🤝 **Bus-to-Auto handoff** — watch your bus, get pinged before your stop, then book an auto with pickup and drop prefilled
- 🏟️ **Commute Arena** — saved commutes compete: best time, last time, weekly wrapped
- 🕑 **Route timeline** — every stop from where you are, vertical or horizontal
- 🚧 **Road advisories** from Hyderabad traffic police
- 🚆 **Live Indian Railways** via RailRadar: train tracking with route geometry on the map, delay/ETA/next halt, live station boards and station search
- 🧭 **360° rotatable maps** (Ctrl/right-drag or two-finger gesture, plus a reset-North control) with live-location pin
- 📶 **Offline city graph** — stops, routes, departures and plans are cached, so the app keeps working when the network drops
- 🗣️ **English / తెలుగు** labels and place names on the transit screens

> Bus data from [reclaim.city TGSRTC](https://maps.reclaim.city/tgsrtc/) — free, open, no login, works in any phone browser. Credit: reclaim.city.

### 🛍️ Nearby services

- **Real places from OpenStreetMap** around your GPS (pharmacy, grocery, meat shop, laundry, electrician, plumber…) with category filters and map pins
- **Shared listings** from the backend, with phone / WhatsApp contact
- **Chat threads**, **bookings** (request → accept / decline → complete) and **UPI payment links**
- Smart form: category hints plus **AI-generated indicator tags** ("24×7", "Home delivery"…) saved with the listing

---


## ⚔️ MetrePi vs. the giants

| | 🛺 MetrePi | 🚕 Big apps |
|---|---|---|
| Commission | **0% — driver keeps every rupee** | 20–30% silently sliced |
| Surge | None. Ever. | "Demand is high" 😬 |
| Fare moment | Agreed **before** the ride | Discovered **during / after** |
| Distance proof | Routing-computed km, same on both phones | Opaque algorithm |
| Lock-in | Open links — any camera works | App walls everywhere |
| Money flow | You → driver, direct | You → platform → driver (eventually) |

> **Fare formula, carved in stone:** `base + km × agreed rate + night surcharge (if any)` — clamped to a fair floor/ceiling band.

---

## 🏗️ Under the hood

```mermaid
flowchart LR
    subgraph GH["☁️ GitHub Pages — static, global, free"]
        D["/ demo"]
        A["/app/ real app"]
        W["/metrepi/ React PWA"]
    end
    W -->|"rides · offers · chat · GPS · OTP-by-email"| GS["⚙️ Backend<br/>app code"]
    A --> GS
    GS --> DB[("📊 Data store<br/>Users · Drivers · Rides · Events")]
    GS --> DR[("📁 Document vault<br/>KYC docs")]
    W -->|"shortest route"| OSRM["🧭 OSRM"]
    W <-->|"instant P2P fallback"| PJ["📡 PeerJS / WebRTC"]
    GS -->|"OTP + welcome + admin mail"| ML["✉️ Mail"]
```

**Design creed:** *static-first, backend-optional, honesty-always.* Signed in? Everything syncs to the backend. Offline or guest? QR + PeerJS still carries the ride. No fake drivers, no fake ETAs — if GPS is off, the UI says so.

State machine, faithfully implemented in both apps:

```text
REQUESTED → QR_GENERATED → DRIVER_JOINED → OFFERED ⇄ COUNTERED → AGREED → IN_PROGRESS → COMPLETED
                                  └─ EXPIRED (QR 5 min · offer 60 s · unlimited counter rounds) ─┘
```

---

## 🧰 Built with

![React](https://img.shields.io/badge/React-19-61DAFB?logo=react)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript)
![Vite](https://img.shields.io/badge/Vite-PWA-646CFF?logo=vite)
![Leaflet](https://img.shields.io/badge/Leaflet-maps-199900?logo=leaflet)
![PeerJS](https://img.shields.io/badge/PeerJS-WebRTC-0ea5e9)
![Backend](https://img.shields.io/badge/Backend-private-orange?style=flat)
![Transit](https://img.shields.io/badge/TGSRTC-Hyderabad-red?style=flat&logo=browser)
![GitHub Pages](https://img.shields.io/badge/GitHub%20Pages-deploy-222?logo=githubpages)

---

## 🚀 Launch sequence

<details open>
<summary><b>▶ Run the web app locally</b></summary>

```bash
git clone https://github.com/suryasticsai/MetrePi.git
cd MetrePi/web
pnpm install
pnpm dev          # → http://localhost:5173
pnpm typecheck    # strict TS, zero errors expected
pnpm test         # 105 tests: fare · negotiation · geo · chat · QR · sync · transit · crowd · commutes · services · i18n
pnpm build        # → web/dist
```

</details>

<details open>
<summary><b>▶ Deploy the backend</b></summary>

1. Deploy [`app/code.gs`](app/code.gs) as a web app — Execute as *Me* · Access *Anyone*
2. Save the `/exec` URL as repo variable **`METREPI_BACKEND_URL`** (Settings → Secrets and variables → Actions → Variables) — injected at deploy, hidden in UI
3. Push to `main` → GitHub Pages ships `/`, `/app/`, `/metrepi/` 🚢

Full runbook: [`BACKEND_SETUP.md`](BACKEND_SETUP.md)

</details>

---

## 📁 The neighbourhood

```text
MetrePi/
├── 🛺 metrepi-logo.png              # the smile of the project
├── index.html · app.js · styles.css # original static demo (untouched)
├── app/                             # real app + backend brain
│   ├── js/  index.html  styles.css
│   ├── code.gs                      # Backend · OTP · KYC · admin · rides · chat · GPS
│   └── BACKEND_SETUP.md
├── web/                             # ⚛️ React PWA → /metrepi/
│   ├── src/screens/   Home · Passenger · Driver · Scan · Requests · Admin · Settings
│   ├── src/components/ Map · Chat · Negotiation · Trip · QR · Profile · Notifications…
│   ├── src/lib/       fare · negotiation · sharelink · backendSync · peer · storage
│   └── public/config.js             # generated at deploy (backend URL, hidden)
└── .github/workflows/               # one workflow ships everything
```

---

## 🛡️ Trust, but verify

- 🔐 OTPs travel **by email only** (`OTP_EXPOSE_CODE=false`) — codes never splash on screen
- 🔑 Start OTP is served **only** to the passenger holding the ride token; public payloads strip it
- 🪪 KYC documents stay private until admin approval — then become public view links
- 🎭 Phone numbers masked; payments untouched (cash/UPI direct — we never hold money)
- 🎲 Random ride/session IDs — never phone or vehicle numbers as identifiers
- 📏 Server/routing-computed distance — GPS theatre can't inflate a fare

> ⚖️ **Legal honesty:** auto fares are regulated in many states. MetrePi is a fare-*agreement* and distance-*estimation* tool, not a fare-setting service. Know your local RTO rules. Not legal advice.

---

## 🤖 AI assistant

Local-first: MetrePi answers from your own data first, then falls back to our CDN wrapper. No model weights and no keys ship to the browser.

- **Trips, drivers, fares** — "who drove the most trips this month?"
- **Transit brain** — plans bus journeys, explains live routes, handles budgets ("₹50 to ECIL") and answers occupancy questions
- **Bus Q&A on the map** — ask about the selected bus (direction, nearest station…)
- **Mode picker** — Bus / Auto / Both, explained from the hour, walking, budget and your commute history
- **Smart transit search** and **service indicator suggestions**
- Clear chat, copyable answers, and source badges (Local / Transit / AI / Table)

All AI calls go through our CDN wrapper.

---


## 🗺️ The journey ahead

- [x] Demo → real app → React PWA, all live from one repo
- [x] Email OTP + PIN · KYC + admin · QR negotiation · chat · start OTP · GPS · SOS · UPI · ratings · notifications
- [ ] 🔁 TURN relay so P2P survives CGNAT everywhere
- [ ] 🏙️ Multi-city fare bands + driver earnings dashboard
- [ ] 📅 Scheduled rides · ⚖️ dispute flow · 🌐 regional languages (తెలుగు · हिन्दी · ಕನ್ನಡ)
- [x] 🤖 AI assistant: transit answers, bus Q&A, mode picker, smart search, service indicators
- [x] 👥 Crowd-sourced route numbers + occupancy with reputation weighting
- [x] 🤝 Bus-to-Auto handoff · 🏟️ Commute Arena · 📶 offline city cache
- [x] 🛍️ Nearby services marketplace (chat · bookings · UPI)
- [x] 🗣️ English / తెలుగు transit labels
- [ ] 🚌 TGSRTC multi-city expansion beyond Hyderabad
- [ ] 🎙️ Voice booking and full-app regional languages
- [ ] 🔔 True background push (needs a push server)

---

## 🤝 Ride along

Commuter, driver, or developer — pull up a seat:

```bash
git checkout -b feat/your-brilliant-idea
# …build something lovely…
pnpm --prefix web typecheck && pnpm --prefix web test && pnpm --prefix web build
git commit -m "feat: ..." && git push && open a PR 🚀
```

Open an issue first for big ideas; include device/OS + steps for bugs. Good first rides: city fare bands, QR expiry polish, language toggles.

## 📄 License

MIT — see [`LICENSE`](LICENSE). Steal the idea, credit the meter.

---

<p align="center">
  <img src="./metrepi-logo.png?v=b95b9200" alt="MetrePi" width="84" />
  <br/>
  <strong>MetrePi</strong> — <em>One commitment for your ride, let's put the meter on every ride.</em> 🛺💨
</p>

<p align="center">
  <sub>Built for college commutes, daily-wage journeys, and every driver who'd rather haggle fairly than pay a platform tax.</sub>
</p>
