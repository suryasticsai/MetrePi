# MetrePi 🛺⚖️

> **One commitment for your ride, let's put on meter for every ride.**

**Try it now**
- 🌐 **Static demo:** https://suryasticsai.github.io/MetrePi/
- 🚀 **Real working app (Google Sheets backend):** https://suryasticsai.github.io/MetrePi/app/
- ⚛️ **Serverless web app (React + PeerJS):** https://suryasticsai.github.io/MetrePi/metrepi/

[![Status](https://img.shields.io/badge/status-working%20prototype-green)]()
[![Platform](https://img.shields.io/badge/platform-web-brightgreen)]()
[![License](https://img.shields.io/badge/license-MIT-green)]()
[![PRs](https://img.shields.io/badge/PRs-welcome-brightgreen)]()

**MetrePi** is a per-kilometre fare negotiation app for auto-rickshaw commuters. It lets a passenger and a nearby driver agree on a fair per-km rate before the trip starts — with server-verified distance, live GPS tracking, and zero platform commission.

---

## 🚀 Live apps (GitHub Pages)

- **Original app** → <https://suryasticsai.github.io/MetrePi/> and <https://suryasticsai.github.io/MetrePi/app/>
  (no-build, optional Google Apps Script backend; see [`BACKEND_SETUP.md`](BACKEND_SETUP.md) / [`app/BACKEND_SETUP.md`](app/BACKEND_SETUP.md)).
- **MetrePi web (new, fully serverless Vite/React app)** → <https://suryasticsai.github.io/MetrePi/metrepi/>
  — source in [`web/`](web/). No backend, no keys; road distance via public OSRM + OpenStreetMap, realtime negotiation/tracking
  via **PeerJS P2P**, exact README **state machine + fare formula**, single-use QR, UPI, SOS. Installable PWA.
  See [`web/README.md`](web/README.md) for architecture + honest limits of static hosting.

Both are produced by the single [`.github/workflows/deploy-pages.yml`](.github/workflows/deploy-pages.yml)
workflow on push to `main`. Original apps are untouched; the new app is **added** under `/metrepi`.

## Table of Contents

- [Overview](#overview)
- [The Problem](#the-problem)
- [The Solution](#the-solution)
- [Why Not Ola / Uber?](#why-not-ola--uber)
- [Key Features](#key-features)
- [How It Works](#how-it-works)
- [Architecture](#architecture)
- [Tech Stack](#tech-stack)
- [Data Model](#data-model)
- [API Design](#api-design)
- [Negotiation State Machine](#negotiation-state-machine)
- [Live Tracking (WebRTC / PeerJS)](#live-tracking-webrtc--peerjs)
- [Fare Calculation](#fare-calculation)
- [Security & Privacy](#security--privacy)
- [Legal & Compliance](#legal--compliance)
- [Project Status & Roadmap](#project-status--roadmap)
- [Getting Started](#getting-started)
- [Repository Structure](#repository-structure)
- [Contributing](#contributing)
- [License](#license)
- [Acknowledgements](#acknowledgements)

---

## Overview

Daily commuters in areas without community or state RTC bus service depend on auto-rickshaws, but fares are arbitrary and often unfair. Existing ride-hailing apps add commission, surge pricing, and platform lock-in.

MetrePi removes the middleman: the passenger and the driver standing in front of them agree on a **per-km rate**, the app computes the **actual road distance**, and the fare is simply `distance × agreed rate`. Payment happens directly between the two parties via cash or UPI — MetrePi never touches the money.

**Built for:** college commuters, daily wage travellers, and auto drivers who want more trips without losing 20–30% to a platform.

---

## Real app & backend

- **Demo (untouched):** https://suryasticsai.github.io/MetrePi/
- **Real app:** https://suryasticsai.github.io/MetrePi/app/
- **Backend source:** `app/code.gs` (Google Apps Script + Sheets + Drive)
- **Setup:** `app/BACKEND_SETUP.md`

The real app is a no-build static web app. Its Apps Script Web App URL is **not shown on any UI**. It is injected at build time from the GitHub repository variable `METREPI_BACKEND_URL` (Settings → Secrets and variables → Actions → Variables) by `.github/workflows/deploy-pages.yml`, which writes `app/config.js`. GitHub Pages source is **GitHub Actions**.

OTP registration/login is **email, not SMS**: `sendOtp` emails a 6-digit code to the registered address via Apps Script `MailApp`; `verifyOtp` then creates a session; `registerWithOtp` registers the account. Driver KYC is uploaded to Google Drive and needs **admin approval**. Set `ADMIN_EMAILS` in `code.gs`. `OTP_EXPOSE_CODE=true` returns the code for testing; set `false` in production.

---

## The Problem

- 🚌 **No bus coverage** in many neighbourhoods and college routes.
- 🛺 **Auto fares are arbitrary** — no meter, no receipt, no transparency.
- 📱 **Ola / Uber are rejected** by many commuters and drivers because of commission, surge, and platform dependency.
- 🤝 **Negotiation already happens** — but verbally, without distance verification, and with no safety net.

---

## The Solution

MetrePi provides a lightweight, commission-free marketplace for **one specific interaction**: agreeing on a per-km auto fare for a specific trip.

| Traditional auto | MetrePi |
|---|---|
| Verbal, arbitrary fare | Per-km rate agreed in-app |
| No distance proof | Server-computed road distance |
| No tracking | Live GPS tracking once trip starts |
| No record | Trip history + final fare |
| No safety net | SOS + trip-share link |
| Platform commission (Ola/Uber) | **Zero commission** — cash/UPI direct |

---

## Why Not Ola / Uber?

- **No commission** — the driver keeps 100% of the fare.
- **No surge pricing** — the rate is negotiated, not algorithmically inflated.
- **No platform lock-in** — the app is a facilitator, not an intermediary.
- **Hyper-local** — designed for short, repeat commutes, not long city trips.
- **Transparent** — both sides see the same distance and the same final fare.

---

## Key Features

### For Passengers
- 📍 Enter drop location → see server-computed distance.
- 💬 Negotiate per-km rate (max 3 rounds, 60-second timeout per round).
- 🔳 Show a single-use QR code for a nearby driver to scan.
- 👤 See driver details: name, photo, vehicle registration, masked phone number.
- 🗺️ Live GPS tracking of the journey.
- 🔗 Share trip link with a family contact.
- 🆘 SOS button (calls 112 + notifies emergency contact).
- 💸 Pay by cash or UPI deep link.

### For Drivers
- 📷 Scan passenger QR to view drop location, distance, and offered per-km rate.
- ✅ Accept or counter-offer the per-km rate.
- 🪪 Verified onboarding: licence, vehicle registration, UPI ID, phone.
- 📈 More trips without platform commission.
- 🌐 Low-data-friendly UI for low-end Android devices.

---

## How It Works

```mermaid
sequenceDiagram
    participant P as Passenger
    participant S as MetrePi Server
    participant D as Driver

    P->>S: Enter drop location
    S->>S: Compute road distance (OSRM/Google)
    S-->>P: Distance + suggested rate band
    P->>S: Set per-km offer
    S-->>P: Single-use QR (5-min TTL)
    D->>S: Scan QR
    S-->>D: Drop location + distance + offered rate
    D->>S: Accept or counter-offer (≤3 rounds)
    S-->>P: Driver details + masked phone
    S-->>D: Passenger details + trip session ID
    Note over P,D: Trip starts — live GPS tracking
    D->>S: End trip
    S->>S: final_fare = road_distance_km × agreed_rate + base + surcharge
    S-->>P: Final fare
    S-->>D: Final fare
    P->>D: Pay by cash or UPI deep link
```

---

Architecture

```mermaid
flowchart LR
    PA[Passenger App] --> GW[API Gateway / Auth]
    DA[Driver App] --> GW
    GW --> RS[Ride Service]
    RS --> PG[(PostgreSQL + PostGIS)]
    RS --> RD[(Redis)]
    RS --> RT[Routing / Distance API]
    RS --> NS[Notification Service]
    RS --> RG[Realtime Gateway]
    RG --> WS[WebSocket / WebRTC Signaling]
    RG --> TURN[TURN Relay]
```

Component Responsibilities

Component Responsibility
Client Apps Shared Flutter/React Native app with role switch (passenger/driver), QR camera, maps
API Gateway / Auth OTP login, JWT issuance with role claims
Ride Service Ride requests, negotiation state machine, fare calculation, trip lifecycle
Distance Service Road distance + polyline via OSRM (self-hosted) or Google Directions
Realtime Gateway WebSocket offer relay, WebRTC signaling, TURN fallback
PostgreSQL + PostGIS Users, drivers, vehicles, ride requests, offers, trips; geo index for nearby drivers
Redis Driver presence (geohash), offer timers, QR token TTL, rate limiting
Notification Service OTP SMS, push notifications

---

Tech Stack

Layer Choice Notes
Mobile Flutter or React Native One codebase, both platforms, camera for QR
Backend Node.js (NestJS) or Go Ride service + state machine
Database PostgreSQL + PostGIS Geo queries, relational integrity
Cache Redis Presence, TTL, rate limiting
Distance OSRM (self-hosted) or Google Directions OSRM is cheaper at scale
Realtime WebSocket + WebRTC (LiveKit / coturn) TURN fallback required
Auth Phone OTP + JWT Role-based claims
Payments UPI deep link (upi://pay) No funds held by MetrePi
Maps Mapbox / Google Maps SDK Client-side rendering
Hosting Railway / Fly.io / AWS Start small, scale later

Note: The stack is a recommendation. The repo is currently in the design phase; implementation choices can be revisited.

---

Data Model

```sql
users(id, phone, role_flags, kyc_status, created_at)

drivers(id, user_id, name, photo_url, licence_no, upi_id, phone, rating)

vehicles(id, driver_id, reg_no UNIQUE, model, verified_at)

ride_requests(
  id, passenger_id, pickup_geog, drop_geog, distance_m,
  polyline, suggested_rate, status, qr_token, qr_expires_at, created_at
)

offers(id, ride_request_id, actor, per_km_rate, created_at, expires_at)

trips(
  id, ride_request_id, driver_id, agreed_rate, start_at, end_at,
  actual_distance_m, final_fare, status
)

location_pings(trip_id, driver_id, geog, ts)  -- ephemeral, purge after 30 days

disputes(id, trip_id, raised_by, reason, status)
```

---

API Design

Method Endpoint Description
POST /auth/otp/send Send OTP to phone
POST /auth/otp/verify Verify OTP, return JWT
POST /drivers/onboard Submit driver KYC + vehicle details
POST /rides/request Create ride request, return distance + QR token
POST /rides/scan Driver scans QR, joins ride request
POST /rides/{id}/offer Submit per-km offer or counter-offer
POST /rides/{id}/accept Accept the current offer
POST /trips/{id}/start Start trip, begin location streaming
POST /trips/{id}/end End trip, compute final fare
POST /trips/{id}/location Driver location ping (fallback)
GET /trips/{id}/track Passenger subscribes to live location
POST /trips/{id}/sos Trigger SOS
POST /trips/{id}/dispute Raise a dispute
GET /trips/{id}/upi-link Generate UPI deep link

---

Negotiation State Machine

```mermaid
stateDiagram-v2
    [*] --> REQUESTED
    REQUESTED --> QR_GENERATED
    QR_GENERATED --> DRIVER_JOINED : Driver scans QR
    DRIVER_JOINED --> OFFERED : Passenger offer visible
    OFFERED --> COUNTERED : Driver counter-offers
    COUNTERED --> OFFERED : Passenger counter-offers
    OFFERED --> AGREED : Driver accepts
    COUNTERED --> AGREED : Passenger accepts
    AGREED --> IN_PROGRESS : Trip starts
    IN_PROGRESS --> COMPLETED : Trip ends
    COMPLETED --> [*]
    QR_GENERATED --> EXPIRED : 5-min TTL
    OFFERED --> EXPIRED : 60-sec timeout
    COUNTERED --> EXPIRED : 60-sec timeout
    AGREED --> CANCELLED : Either party cancels
```

Rules:

· Maximum 3 negotiation rounds (offer → counter → final).
· Each offer expires in 60 seconds.
· QR token expires in 5 minutes.
· Per-km rate is clamped between a configurable floor and ceiling (per city/state).
· After agreement, no further rate changes.

---

Live Tracking (WebRTC / PeerJS)

Design decision (updated from the original idea)

The original concept used the passenger's phone number as the PeerJS peer ID and the driver's vehicle registration number as theirs. This has three serious problems:

Issue Risk
Enumerable IDs Anyone who knows a phone number can impersonate that peer
Phone numbers as identifiers Privacy leak and guessable
P2P on CGNAT Most Indian mobile networks use CGNAT; direct WebRTC connections frequently fail

Recommended approach

· Server-issued random session ID per trip (UUID), never phone or vehicle numbers.
· Authenticate the session with the passenger/driver JWT.
· Use LiveKit (or self-hosted coturn) for TURN relay — expect 20–40% of sessions to relay.
· Keep a WebSocket location fallback so tracking never dies completely.
· Phone numbers and registration numbers remain display data in PostgreSQL, never connection identifiers.

```mermaid
sequenceDiagram
    participant P as Passenger App
    participant S as Realtime Gateway
    participant D as Driver App

    D->>S: Join trip session (JWT)
    P->>S: Join trip session (JWT)
    S-->>D: ICE servers + session token
    S-->>P: ICE servers + session token
    D->>P: WebRTC data channel (location)
    alt Direct P2P fails (CGNAT)
        D->>TURN: Relay via TURN
        TURN->>P: Location data
    end
    Note over P,D: WebSocket fallback if WebRTC fails entirely
```

---

Fare Calculation

```
final_fare = base_fare
           + (road_distance_km × agreed_per_km_rate)
           + night_surcharge
```

· Distance is computed server-side from a routing API — never trusted from device GPS.
· Agreed rate is clamped between a configurable floor and ceiling.
· Night surcharge is optional and configurable per city.
· Both passenger and driver see the same final fare.

MetrePi does not hold, transfer, or process payments. Payment is cash or a UPI deep link directly to the driver's UPI ID.

---

Security & Privacy

· 🔐 OTP-based auth for both roles; short-lived JWTs.
· 🪪 Driver KYC: licence, vehicle registration, and photo verified before going live.
· 🎲 Random session IDs for realtime connections — no phone numbers or vehicle numbers as peer IDs.
· 🗺️ Server-computed distance — GPS spoofing cannot inflate the fare.
· 📵 Masked phone numbers in the UI; calls/messages stay in-app where possible.
· 🧹 Location pings purged after 30 days.
· 🚫 No payment data stored — only the driver's UPI ID.
· 📊 Rate limiting on OTP and offer endpoints.

---

Legal & Compliance

⚠️ Important: Auto-rickshaw fares are regulated in many Indian states. A "negotiation" app may conflict with RTO meter rules. MetrePi should be positioned as a fare agreement and distance-estimation tool, not a fare-setting service.

Before launch:

· Obtain a local legal opinion on per-km fare negotiation in your target city/state.
· Confirm whether driver onboarding requires additional RTO compliance.
· Keep v1 payment-free (cash + UPI deep link) to avoid payment-aggregator licensing.
· Publish clear terms of service and a privacy policy.

---

Project Status & Roadmap

Current status: 🟢 Working prototype — static demo + real app (`app/`) + Apps Script backend. PRD retained; production hardening remains.

Phase 0 — Corridor MVP (2–3 weeks)

☐ Phone OTP auth (passenger + driver)
☐ Driver onboarding + KYC capture
☐ Server-side road distance
☐ Per-km negotiation (3 rounds, 60s timeout)
☐ Single-use QR (5-min TTL)
☐ WebSocket live tracking
☐ Trip start/end + final fare

Phase 1 — Safety & Payments

☐ WebRTC tracking with TURN relay
☐ UPI deep link
☐ SOS + trip share
☐ Dispute flow
☐ Ratings

Phase 2 — Scale

☐ Multi-city fare configuration
☐ Driver earnings dashboard
☐ Scheduled rides
☐ Admin console

---

Getting Started

Note: The static prototype and the real app need no build. The real app requires a deployed `code.gs` Web App and `METREPI_BACKEND_URL`. The detailed local development notes below describe the target full stack for production.

Prerequisites

· Flutter SDK or React Native CLI
· Node.js 20+ (or Go 1.22+)
· PostgreSQL 16 with PostGIS
· Redis 7
· Docker (recommended for local services)
· An OSRM instance or Google Directions API key
· A LiveKit / coturn instance for TURN

Local Setup (planned)

```bash
# 1. Clone the repo
git clone https://github.com/suryasticsai/MetrePi.git
cd MetrePi

# 2. Start infrastructure
docker compose up -d   # Postgres + PostGIS, Redis, OSRM

# 3. Backend
cd server
cp .env.example .env   # add DB, Redis, OSRM/Google, JWT secrets
npm install
npm run migrate
npm run dev

# 4. Mobile app
cd ../app
flutter pub get
flutter run
```

Environment Variables (planned)

Variable Description
DATABASE_URL PostgreSQL connection string
REDIS_URL Redis connection string
JWT_SECRET JWT signing secret
OSRM_BASE_URL OSRM routing server URL
GOOGLE_MAPS_API_KEY Fallback distance API key
LIVEKIT_URL / TURN_URL WebRTC infrastructure
OTP_PROVIDER_KEY SMS/OTP provider key

---

Repository Structure

```
MetrePi/
├── index.html           # untouched static demo
├── styles.css
├── app.js
├── app/                 # real no-build web app
│   ├── index.html
│   ├── styles.css
│   ├── config.js        # generated at deploy time from METREPI_BACKEND_URL
│   ├── js/
│   │   ├── api.js       # Apps Script Web App client
│   │   ├── app.js       # router, views, QR, map, GPS, actions
│   │   └── store.js     # local-first helpers + QR links
│   ├── code.gs          # Google Apps Script backend (Sheets + Drive + OTP + KYC + admin)
│   └── BACKEND_SETUP.md
├── .github/workflows/deploy-pages.yml
└── README.md

Production target (still planned for scale): server/ + infra/ + PostGIS/Redis/OSRM/LiveKit.
```

---

Contributing

Contributions are welcome — especially from commuters, auto drivers, and developers familiar with Indian mobility.

1. Fork the repo.
2. Create a feature branch: git checkout -b feat/your-feature.
3. Commit your changes: git commit -m "feat: add ...".
4. Push and open a Pull Request.

Please open an issue first for major changes. For bug reports, include steps to reproduce and device/OS details.

Good first issues (planned)

☐ Add a city-specific fare floor/ceiling config
☐ Improve QR token expiry UX
☐ Add a Kannada/Hindi/Telugu language toggle
☐ Write unit tests for the negotiation state machine

---

License

MIT License — see LICENSE for details.

---

Acknowledgements

· Inspired by everyday auto-rickshaw commutes where the meter is a suggestion, not a rule.
· Built with the belief that fairness does not require a middleman.
· Thanks to the open-source routing, mapping, and realtime communities.

---
<p align="center">
  <strong>MetrePi</strong> — One commitment for your ride, let's put on meter for every ride. 🛺
</p>
