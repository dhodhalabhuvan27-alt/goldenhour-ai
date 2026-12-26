# GoldenHour AI

**Live Public App (Netlify HTTPS):** https://goldenhour-ai.netlify.app

- Dispatch Console: https://goldenhour-ai.netlify.app/
- Phone Crash Sensor & First-Aid: https://goldenhour-ai.netlify.app/sensor
- Hospital ER Bed Portal: https://goldenhour-ai.netlify.app/hospital

GoldenHour AI is a real-time emergency response web application for the "Emergency Care that Saves Crash Victims" challenge. It connects a dispatch map (`/`), a vehicle crash sensor and bystander first-aid co-pilot (`/sensor`), and a live hospital ER bed portal (`/hospital`) so crash alerts, real nearby hospital discovery, street-level routing, zero-bed hospital rerouting, Apple/Google Maps navigation, and voice-guided first-aid work together seamlessly.

## Problem Statement

Critical minutes of the Golden Hour are lost after road crashes because of three bottlenecks:

- Delayed crash reporting when drivers are unresponsive or disoriented
- Ambulances driving to the closest emergency room only to divert when trauma and ICU beds are full
- Untrained bystanders making dangerous first-aid mistakes, such as moving victims with possible spinal injuries

## Real-Time Architecture

```mermaid
flowchart LR
    Sensor["/sensor Mobile View"] <--> Sync["Supabase Realtime or BroadcastChannel"]
    Command["/ Dispatch Console"] <--> Sync
    Hospital["/hospital ER Bed Portal"] <--> Sync
    Command --> Overpass["OSM Overpass API (12 km)"]
    Command --> OSRM["OSRM Public Road Routing"]
    Command --> Maps["Esri Streets, Apple & Google Maps"]
    Command -.-> API["Optional FastAPI Backend"]
    API --> Telegram["Telegram Bot API"]
    API --> Gemini["Gemini First-Aid AI"]
```

## Three Synced Views

- **`/` (Dispatch Console):** Opens on calm standby monitoring (`Use My Location` pulls your GPS and real hospitals within 12 km via **OpenStreetMap Overpass**; `Report Real Crash` dispatches an emergency immediately). Displays a high-visibility **Esri `World_Street_Map` Leaflet map** (zero API key required, Topo + offline Simple Map fallbacks) plus a one-click toggle to an interactive Three.js **3D City** view aligned 1:1 on the exact same Web Mercator street map tiles. Includes real **OSRM** street-level GeoJSON routes, Golden-Hour 1x real-time clock, zero-bed bypass explanation banner, **LIVE REROUTE TRIGGERED — ER AT CAPACITY** alert banner, **Apple Maps** & **Google Maps** navigation links (`To Crash Scene` and `Full Golden-Hour Route`) with **Nav QR**, and **Telegram** dispatch alert preview/send.
- **`/sensor` (Vehicle Crash Detector & First-Aid Co-Pilot):** Handles iOS Safari `DeviceMotionEvent.requestPermission()`, Android motion listeners, and `Geolocation API watchPosition`. Uses `g = sqrt(ax^2 + ay^2 + az^2) / 9.81`, defaults to **Standard Crash (8.0G)** with optional **High Sensitivity (3.0G)** calibration, triggers a 10-second Web Audio cancel countdown with **I'M OK — CANCEL** and **Send SOS Immediately**, and transitions into checkable post-crash first-aid cards with a **DO NOT MOVE VICTIM — SPINAL RISK** warning, Web Speech read-aloud, and **First-Aid Helper** Q&A (Gemini via FastAPI backend when configured, built-in safety rules otherwise).
- **`/hospital` (Live ER Bed Capacity Desk):** Lists active local hospitals with Trauma Level, specialist readiness, incoming ambulance ETA, and live `+` / `−` / `Set 0` controls. Dropping the assigned hospital to `0` beds syncs immediately to `/`, recalculates OSRM routing, updates both Apple & Google Maps destination coordinates, shows the reroute banner, and fires an updated alert.

## Triage & Dispatch Formulas

- **Impact G-force:** Up to 32 points (escalates above 8 G and 18 G)
- **Speed drop:** Up to 24 points (escalates above 45 km/h and 80 km/h)
- **Vehicle rollover:** +18 points (activates spinal trauma warning)
- **Airbag deployment:** +8 points
- **Consciousness status:** +20 unresponsive, +10 unknown, 0 responsive
- **Multiple occupants:** +2 points per additional occupant (capped at +6)
- **Triage tiers:** `Low` (0–24), `Moderate` (25–49), `Severe` (50–74), `Critical` (75–100)
- **Phone G-meter formula:** `g = sqrt(ax^2 + ay^2 + az^2) / 9.81`
- **Hospital score (open beds > 0 only):** Travel ETA (40%) + Trauma level fit (25%) + Specialist readiness (20%) + Bed capacity cushion (15%). Any hospital at `0` available trauma beds is hard-filtered out and listed as skipped

## Setup Instructions

### Local Development

```bash
chmod +x start.sh
./start.sh
```

Open `http://127.0.0.1:5173` (plus `/sensor` and `/hospital` in extra tabs). FastAPI endpoints live at `http://127.0.0.1:8000` including `/api/triage`, `/api/dispatch`, `/api/notify/telegram`, `/api/first-aid/ask`, `/api/integrations/status`, `/api/iot/telemetry`, and `/ws/live`.

Run backend unit tests:

```bash
.venv/bin/python -m unittest discover -s tests -v
```

### API Key Safety (Server-Side Only)

Secret tokens (`TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`, `GEMINI_API_KEY`) must **never** be prefixed with `VITE_` or stored in browser `localStorage`:

1. Copy `.env.example` to `.env` in the project root (excluded by `.gitignore` and `package_submission.sh`)
2. Set `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`, and `GEMINI_API_KEY` inside `.env`
3. Restart `./start.sh` — FastAPI proxies all Telegram and Gemini calls server-side and exposes only safe booleans via `/api/integrations/status`

When unset, Telegram runs in safe preview mode with clickable Apple Maps and Google Maps full-route buttons, and first-aid Q&A uses the built-in safety helper.

### Multi-Device Sync (Optional Supabase Realtime)

Set the public non-secret `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` (protected with Supabase Row Level Security) in Netlify environment variables to sync phones and laptops across cellular networks. Without them, browser `BroadcastChannel` + `localStorage` automatically keep tabs on one device synchronized.

### Netlify Deployment

`netlify.toml` configures `base = "frontend"`, `command = "npm run build"`, `publish = "dist"`, and SPA fallback redirects (`/* /index.html 200`) so `/`, `/sensor`, and `/hospital` load directly over HTTPS (required for iOS/Android motion and GPS sensors).

## Data Transparency

Hospitals and street-level road routes pull live from OpenStreetMap Overpass and OSRM, and basemap tiles render from Esri `World_Street_Map` (zero paid API key required). Initial ER bed counts and ambulance standby positions reflect live operator/hospital-desk entries until connected to municipal CAD or hospital HMS feeds.

## License

Released under the [MIT License](LICENSE).
