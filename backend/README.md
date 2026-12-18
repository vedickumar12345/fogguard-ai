# FogGuard AI — FastAPI Backend

Python + FastAPI backend for live Open-Meteo weather intelligence, deterministic fog risk scoring, and rule-based winter road safety recommendations.

## Structure

- `app/main.py` — FastAPI app, CORS, sliding-window rate limiter, structured logging, error handlers
- `app/config.py` — Environment configuration
- `app/models/` — Pydantic request and response schemas
- `app/services/weather_service.py` — Open-Meteo geocoding + forecast retrieval with retries, timeout handling, and TTL cache
- `app/services/risk_engine.py` — Deterministic 0–100 weighted fog risk scorer (`0–24 LOW`, `25–49 MODERATE`, `50–74 HIGH`, `75–100 CRITICAL`)
- `app/services/recommendation_service.py` — Rule-based travel safety recommendations
- `app/routes/` — Modular API routers (`health`, `weather`, `risk`, `community`)
- `tests/test_backend.py` — Mocked FastAPI + service unit tests

## Run Locally

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```

Swagger API documentation is available at `http://127.0.0.1:8000/docs`.

## Run Tests

```bash
cd backend
pytest -v
```
