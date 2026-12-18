"""Local JSON-backed store for community reports, alerts, and recorded observations."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
import json
from pathlib import Path
import re
from typing import Any, Dict, List, Optional
import uuid

from app.models.risk import FogRiskResultModel
from app.models.weather import WeatherDataModel

DATA_DIR = Path(__file__).resolve().parents[2] / ".fogguard_data"
DATA_FILE = DATA_DIR / "store.json"

ALLOWED_INTENSITIES = ("Light Fog", "Moderate Fog", "Dense Fog", "Extremely Dense Fog")
ALLOWED_VISIBILITIES = ("Above 1 km", "500 m – 1 km", "200 m – 500 m", "Below 200 m", "Unknown")
ALLOWED_ROADS = (
    "Clear",
    "Wet / Damp",
    "Slippery / Frost",
    "Poor Lane Visibility",
    "Heavy Slow Traffic",
    "Unknown",
)


def sanitize_text(value: Optional[str], max_len: int = 300) -> str:
    if not value:
        return ""
    cleaned = re.sub(r"<[^>]*>", " ", value)
    cleaned = re.sub(r"[\x00-\x1f\x7f]", " ", cleaned)
    cleaned = re.sub(r"\s+", " ", cleaned).strip()
    return cleaned[:max_len]


def normalize_location_key(value: str) -> str:
    cleaned = sanitize_text(value, 120).lower()
    cleaned = re.sub(r"[^a-z0-9\s,.-]", "", cleaned)
    return re.sub(r"\s+", " ", cleaned).strip()


class LocalStateStore:
    def __init__(self) -> None:
        self.reports: List[Dict[str, Any]] = []
        self.alerts: List[Dict[str, Any]] = []
        self.observations: List[Dict[str, Any]] = []
        self._load()

    def _load(self) -> None:
        try:
            if DATA_FILE.exists():
                data = json.loads(DATA_FILE.read_text(encoding="utf-8"))
                self.reports = list(data.get("reports") or [])
                self.alerts = list(data.get("alerts") or [])
                self.observations = list(data.get("observations") or [])
        except Exception:
            self.reports, self.alerts, self.observations = [], [], []

    def _persist(self) -> None:
        try:
            DATA_DIR.mkdir(parents=True, exist_ok=True)
            payload = {
                "reports": self.reports[:500],
                "alerts": self.alerts[:300],
                "observations": self.observations[:200],
            }
            DATA_FILE.write_text(json.dumps(payload, indent=2), encoding="utf-8")
        except Exception:
            pass

    def reset(self) -> None:
        self.reports.clear()
        self.alerts.clear()
        self.observations.clear()
        self._persist()

    def record_observation(self, weather: WeatherDataModel, risk: FogRiskResultModel) -> None:
        norm = normalize_location_key(weather.location.display_name)
        obs = {
            "id": f"obs_{uuid.uuid4().hex[:10]}",
            "location": weather.location.display_name,
            "normalizedLocation": norm,
            "latitude": weather.location.latitude,
            "longitude": weather.location.longitude,
            "temperatureC": weather.temperature_c,
            "humidityPct": weather.relative_humidity_pct,
            "visibilityMeters": weather.visibility_meters,
            "riskScore": risk.risk_score,
            "riskLevel": risk.risk_category,
            "explanation": risk.explanation,
            "observedAt": weather.observed_at,
            "fetchedAt": weather.fetched_at,
            "isStale": weather.is_stale,
        }

        cutoff = datetime.now(timezone.utc) - timedelta(minutes=5)
        replaced = False
        for i, existing in enumerate(self.observations):
            if existing.get("normalizedLocation") == norm:
                try:
                    ts = datetime.fromisoformat(existing["fetchedAt"])
                    if ts >= cutoff:
                        self.observations[i] = obs
                        replaced = True
                        break
                except Exception:
                    pass
        if not replaced:
            self.observations.insert(0, obs)
        self._persist()

    def evaluate_and_add_alerts(
        self,
        weather: WeatherDataModel,
        risk: FogRiskResultModel,
        precautions: List[str],
    ) -> List[Dict[str, Any]]:
        candidates: List[tuple[str, str, str]] = []
        if risk.risk_category == "CRITICAL":
            candidates.append(("Critical Fog Risk", "CRITICAL", risk.explanation))
        elif risk.risk_category == "HIGH":
            candidates.append(("High Fog Risk", "HIGH", risk.explanation))

        if weather.visibility_meters is not None and weather.visibility_meters <= 500:
            sev = "CRITICAL" if weather.visibility_meters < 200 else "HIGH"
            candidates.append(
                (
                    "Low Visibility",
                    sev,
                    f"Measured visibility at {weather.location.display_name} is {round(weather.visibility_meters)} m.",
                )
            )

        if not candidates:
            return []

        loc_key = normalize_location_key(weather.location.display_name)
        cooldown = datetime.now(timezone.utc) - timedelta(hours=1)
        created: List[Dict[str, Any]] = []

        for category, severity, explanation in candidates:
            dedupe_key = f"{loc_key}::{category}"
            is_dup = False
            for existing in self.alerts:
                if existing.get("dedupeKey") == dedupe_key:
                    try:
                        if datetime.fromisoformat(existing["timestamp"]) >= cooldown:
                            is_dup = True
                            break
                    except Exception:
                        pass
            if not is_dup:
                alert = {
                    "id": f"alt_{uuid.uuid4().hex[:10]}",
                    "category": category,
                    "severity": severity,
                    "location": weather.location.display_name,
                    "latitude": weather.location.latitude,
                    "longitude": weather.location.longitude,
                    "timestamp": datetime.now(timezone.utc).isoformat(),
                    "riskScore": risk.risk_score,
                    "explanation": explanation,
                    "precautions": precautions[:4],
                    "dedupeKey": dedupe_key,
                    "active": True,
                }
                self.alerts.insert(0, alert)
                created.append(alert)

        if created:
            self._persist()
        return created


store = LocalStateStore()
