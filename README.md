# FogGuard AI

**Predict. Decide. Act. Protect.**

Built by **Team Aether** for the **AWS Winter Hackathon** — FogGuard AI is a public winter road safety platform that combines **AWS Bedrock (Amazon Nova)**, **Amazon DynamoDB**, live **Open-Meteo** weather data, **OSRM** highway geometry, and a transparent deterministic **Fog Risk Engine (0–100)**. No login or signup required.

---

## Why FogGuard AI?

Every winter across India, dense highway fog turns routine morning commutes into zero-visibility guesswork. FogGuard AI gives riders, car drivers, heavy-truck operators, and families honest, real-time fog guidance grounded strictly in measured weather data — **never hallucinated LLM scores**.

---

## Key Features

- **Highway Fog ETA Routing (`/map`)** — Maps real OSRM road curves across 5 checkpoints, evaluates each stretch at your arrival hour, and compares departure slots from Now to +10h.
- **Co-Pilot Driving Mode (`/drive-mode`)** — Night-safe radial GPS speedometer (with demo simulation), vehicle-specific safe speed caps, stopping-distance physics, Hindi & English voice alerts, and one-tap **1033 / 108 / 112 + WhatsApp SOS**.
- **Deterministic Risk Engine (`/risk-assessment`)** — Computes every `0–100` fog score strictly from weighted meteorological parameters (`LOW`, `MODERATE`, `HIGH`, `CRITICAL`, or `INDETERMINATE` when required readings are missing).
- **Road Photo Fog Vision & Community Feed (`/community`)** — Upload a dashcam or road photo for instant **AWS Bedrock (Amazon Nova)** multimodal fog analysis (with Gemini Vision fallback), plus crowd reports protected by weather-contradiction checks.
- **Bilingual Safety Assistant (`/assistant`)** — Ask about any city or highway corridor in English, Hindi, or Hinglish with automatic voice briefing readout.
- **Live Alerts & Analytics (`/alerts`, `/analytics`)** — Threshold-based alerts and telemetry computed solely from real assessed observations and submitted reports (zero mock statistics).
- **Installable Offline-Ready PWA** — Works as a standalone mobile/desktop app with cached app shell, last-known weather API fallback on weak highway networks, and an automatic offline indicator.

---

## Live Demo & Screenshots

- **Live App:** [https://fogguard-ai.onrender.com](https://fogguard-ai.onrender.com) *(hosted on Render free tier — first load after inactivity may take ~30–50 seconds)*
- **App Name:** FogGuard AI (Installable PWA · No login required)

### Home & Live Fog Snapshot
![FogGuard AI Home](docs/home.png)

### Core Features
![FogGuard AI Core Features](docs/features.png)

### Interactive Highway Fog Map (Deoghar → Bhagalpur)
![Interactive Highway Fog Map](docs/map.png)

### Arrival-Time Corridor Forecast & Multi-Agent Pipeline
![Highway ETA Corridor Briefing and Departure Slots](docs/corridor-eta.png)

### Co-Pilot Night & Fog Cockpit (Hindi / English Voice + One-Tap SOS)
![Co-Pilot Driving HUD](docs/copilot.png)

### Bilingual Safety Assistant (EN / HI)
![FogGuard Safety Assistant](docs/assistant.png)

### Community Reporting & Road Photo Vision Analyzer
![Community Fog Reporting and Photo Analyzer](docs/community.png)

### About, AWS Architecture & Deterministic Risk Weights
![About FogGuard AI and AWS Architecture](docs/about.png)

### Team Aether & Mobile App Roadmap
![Team Aether Story and Roadmap](docs/team.png)

---

## AWS Architecture & Orchestration

```text
React + Vite Frontend (src/)
        │
        ▼
Unified Express Gateway (server.ts, Port 3000)
        ├── Open-Meteo API ──► Deterministic Fog Risk Engine (0–100)
        ├── OSRM Routing   ──► 5-Point Arrival-Time Highway Forecast
        ├── AI Orchestrator (Auto Priority):
        │       1. AWS Bedrock Tool-Calling Agent (amazon.nova-lite-v1:0 via Converse API + toolConfig)
        │          • Autonomous tools: get_city_fog_risk, analyze_highway_route, get_active_alerts
        │          • Highway corridor briefings & multimodal road-photo fog vision
        │       2. Google Gemini (@google/genai) — seamless fallback
        │       3. Deterministic Safety Rules Engine — offline fallback
        └── AWS Persistence, Storage & Alerts (IaC: infrastructure/template.yaml):
                • Amazon DynamoDB (@aws-sdk/lib-dynamodb) — reports (deduped), alerts & observations
                • Amazon S3 (@aws-sdk/client-s3) — private road/dashcam photo archival (30-day lifecycle)
                • Amazon SNS (@aws-sdk/client-sns) — HIGH/CRITICAL fog threshold alert publishing
                • Local JSON store fallback when AWS credentials are not configured
```

---

## Quick Walkthrough (60 Seconds)

1. **Home (`/`)** — Switch between winter cities (`Deoghar`, `New Delhi`, `Lucknow`, `Patna`) to see live Open-Meteo fog risk updates immediately.
2. **Highway Map (`/map`)** — Run **Deoghar → Bhagalpur** (or click **Scan 5 Cities Live**) and slide departure time (`Now` → `+10h`) to watch checkpoint colors and corridor briefings shift dynamically.
3. **Co-Pilot HUD (`/drive-mode`)** — Turn on the speed simulation slider to trigger overspeed warnings, Hindi/English voice alerts, stopping-distance indicators, and one-tap **1033 / 108 / 112** SOS.
4. **Assistant (`/assistant`)** — Ask *"घने कोहरे में देवघर से भागलपुर यात्रा करना कितना सुरक्षित है?"* with engine set to **`Auto (AWS Bedrock → Gemini → Rules)`**.
5. **Community Vision (`/community`)** — Upload any foggy road photo to auto-detect fog density, visibility range, and road hazards.
6. **About (`/about`)** — Review the AWS stack, deterministic scoring weights, and Team Aether story.

---

## Local Setup

```bash
npm install
npm run dev
```

App and API run together on `http://localhost:3000`.

### Environment Variables

Copy `.env.example` to `.env` (or configure secrets in your hosting environment). **Never commit `.env` or put secrets in `VITE_*` variables.**

| Variable | Purpose |
| :--- | :--- |
| `AWS_REGION` | AWS region for Bedrock and DynamoDB (e.g., `us-east-1`) |
| `AWS_ACCESS_KEY_ID` | Server-side AWS access key |
| `AWS_SECRET_ACCESS_KEY` | Server-side AWS secret key |
| `AWS_BEDROCK_MODEL_ID` | Bedrock model ID (default: `amazon.nova-lite-v1:0`) |
| `AWS_DYNAMODB_TABLE` | Optional DynamoDB table name for persistent storage |
| `AWS_S3_BUCKET` | Optional private S3 bucket name for archiving uploaded road photos |
| `AWS_SNS_TOPIC_ARN` | Optional SNS topic ARN for publishing HIGH/CRITICAL fog alerts |
| `GEMINI_API_KEY` | Optional server-side fallback key for `@google/genai` |
| `PORT` | Server port (default: `3000`) |

Open-Meteo weather and geocoding require **no API key**.

---

## API Endpoints

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/health` | Integration health (Open-Meteo, Bedrock, DynamoDB, Gemini) |
| `GET` | `/api/geocode?q=` | City search & autocomplete |
| `GET` | `/api/weather?location=` | Live meteorological observation |
| `GET` | `/api/risk?location=` | Deterministic fog risk score & factor breakdown |
| `POST` | `/api/assessment` | Full multi-agent assessment (weather, risk, departure windows, vehicle guidance) |
| `POST` | `/api/route/analyze` | OSRM highway geometry + 5-point ETA fog analysis & AI briefing |
| `POST` | `/api/vision/analyze` | Road-photo fog detection (AWS Bedrock Nova Vision → Gemini fallback) |
| `POST` | `/api/assistant/chat` | Grounded bilingual safety assistant (EN/HI) |
| `GET` / `POST` | `/api/reports` | Community fog reports feed & contradiction-checked submission |
| `POST` | `/api/reports/:id/confirm` | Confirm an existing community report |
| `GET` | `/api/alerts` | Threshold-triggered in-app safety alerts |
| `GET` | `/api/analytics` | Live telemetry computed from stored observations & reports |

---

## Deterministic Fog Risk Weights (0–100)

- **Visibility** — up to `40 pts`
- **Relative Humidity** — up to `18 pts`
- **Dew Point Spread (`T − Td`)** — up to `18 pts`
- **Temperature Regime** — up to `10 pts`
- **Wind Speed** — up to `8 pts`
- **Recent Precipitation** — up to `6 pts`

**Bands:** `0–24 LOW` · `25–49 MODERATE` · `50–74 HIGH` · `75–100 CRITICAL` · Missing core inputs → `INDETERMINATE`

> **Disclaimer:** FogGuard AI provides estimated fog-risk indicators from live atmospheric parameters — not official meteorological warnings or safety guarantees.

---

## Verification

```bash
npm test       # Unit tests (Risk Engine, sanitization, bilingual fallback)
npm run lint   # TypeScript typecheck
npm run build  # Production Vite build
```

Deployable AWS infrastructure lives in `infrastructure/template.yaml` (AWS SAM / CloudFormation for DynamoDB, S3, SNS, and least-privilege Bedrock IAM policies). The primary production backend is `server/` (TypeScript + Express); `backend/` is kept only as an archived legacy Python FastAPI reference (`npm run test:py`).

---

## Team Aether

Built with heart, purpose, and late nights for the **AWS Winter Hackathon**:

- **Vedic Kumar** — Co-Creator · Team Aether
- **Sumit Kumar Jha** — Co-Creator · Team Aether
- **Aman Kumar** — Co-Creator · Team Aether
