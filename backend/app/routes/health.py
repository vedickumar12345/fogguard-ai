"""Health check route for FogGuard AI FastAPI backend."""

from __future__ import annotations

from datetime import datetime, timezone
from fastapi import APIRouter

from app.config import settings

router = APIRouter(prefix="/api", tags=["Health"])


@router.get("/health", summary="API health & active integration status")
def get_health():
    return {
        "status": "ok",
        "service": settings.app_name,
        "version": settings.app_version,
        "environment": settings.environment,
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "integrations": {
            "weather": {
                "provider": "Open-Meteo",
                "status": "active",
                "note": "Live geocoding and meteorological data via Open-Meteo API.",
            },
            "risk_engine": {
                "provider": "Deterministic Scoring Engine",
                "status": "active",
                "note": "Weighted meteorological risk calculation (0-100), independent of LLMs.",
            },
            "notifications": {
                "provider": "in-app-only",
                "note": "Alerts are displayed in-app. No SMS, email, or push provider is configured.",
            },
        },
    }
