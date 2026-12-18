"""Supporting endpoints for existing FogGuard AI frontend views (community, alerts, analytics, map)."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
import re
from typing import Any, Dict, List, Optional
import uuid

from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel, Field

from app.services.community_store import (
    ALLOWED_INTENSITIES,
    ALLOWED_ROADS,
    ALLOWED_VISIBILITIES,
    normalize_location_key,
    sanitize_text,
    store,
)
from app.services.recommendation_service import generate_safety_recommendations
from app.services.risk_engine import calculate_fog_risk
from app.services.weather_service import WeatherServiceError, weather_service

router = APIRouter(prefix="/api", tags=["Platform Data"])


class CommunityReportPayload(BaseModel):
    location: str = Field(..., min_length=2, max_length=120)
    latitude: Optional[float] = Field(None, ge=-90, le=90)
    longitude: Optional[float] = Field(None, ge=-180, le=180)
    fogIntensity: str
    visibilityCategory: str
    roadConditions: str = "Unknown"
    description: str = Field("", max_length=400)


class AssistantQueryPayload(BaseModel):
    message: str = Field(..., min_length=2, max_length=600)
    location: Optional[str] = Field(None, max_length=120)


@router.get("/reports", summary="List community fog reports")
def get_reports(
    location: str = Query("", max_length=100),
    intensity: str = Query("All", max_length=40),
):
    loc_filter = normalize_location_key(location)
    filtered = []
    for r in store.reports:
        if loc_filter and loc_filter not in r.get("normalizedLocation", ""):
            continue
        if intensity and intensity != "All" and r.get("fogIntensity") != intensity:
            continue
        filtered.append(r)
    return {"reports": filtered, "total": len(filtered), "storageMode": "local-dev-store"}


@router.post("/reports", status_code=201, summary="Submit a public community fog report")
async def create_report(payload: CommunityReportPayload):
    clean_loc = sanitize_text(payload.location, 120)
    if len(clean_loc) < 2:
        raise HTTPException(status_code=400, detail="Location must be at least 2 characters.")
    if payload.fogIntensity not in ALLOWED_INTENSITIES:
        raise HTTPException(status_code=400, detail="Invalid fog intensity value.")
    if payload.visibilityCategory not in ALLOWED_VISIBILITIES:
        raise HTTPException(status_code=400, detail="Invalid visibility category.")
    if payload.roadConditions not in ALLOWED_ROADS:
        raise HTTPException(status_code=400, detail="Invalid road condition value.")

    lat = payload.latitude
    lon = payload.longitude
    ref_weather = None
    try:
        if lat is None or lon is None:
            matches = await weather_service.search_locations(clean_loc, limit=1)
            if matches:
                lat = matches[0].latitude
                lon = matches[0].longitude
        ref_weather = await weather_service.fetch_weather_by_location_name(clean_loc)
    except Exception:
        ref_weather = None

    norm_loc = normalize_location_key(clean_loc)
    now_utc = datetime.now(timezone.utc)
    cutoff_30m = now_utc - timedelta(minutes=30)

    recent_same = []
    for item in store.reports:
        if item.get("normalizedLocation") == norm_loc:
            try:
                if datetime.fromisoformat(item["timestamp"]) >= cutoff_30m:
                    recent_same.append(item)
            except Exception:
                pass

    is_duplicate = any(
        r.get("fogIntensity") == payload.fogIntensity
        and r.get("visibilityCategory") == payload.visibilityCategory
        for r in recent_same
    )

    is_suspicious = False
    flag_reason = None
    if payload.fogIntensity == "Extremely Dense Fog" and payload.visibilityCategory == "Above 1 km":
        is_suspicious = True
        flag_reason = 'Flagged for review: "Extremely Dense Fog" conflicts with visibility above 1 km.'
    elif ref_weather and ref_weather.visibility_meters is not None and ref_weather.relative_humidity_pct is not None:
        if (
            payload.fogIntensity in ("Dense Fog", "Extremely Dense Fog")
            and ref_weather.visibility_meters >= 10000
            and ref_weather.relative_humidity_pct < 55
        ):
            is_suspicious = True
            flag_reason = "Flagged for review: Reported dense fog conflicts with clear low-humidity Open-Meteo readings."

    status = "Community Report"
    if is_suspicious or is_duplicate:
        status = "Pending Verification"
    elif len(recent_same) >= 2:
        status = "Community Confirmed"

    confidence = 52 + (8 if lat is not None and lon is not None else 0)
    if len(recent_same) > 0 and not is_duplicate:
        confidence += 14
    if is_duplicate:
        confidence -= 18
    if is_suspicious:
        confidence = min(confidence, 24)

    report = {
        "id": f"rep_{uuid.uuid4().hex[:10]}",
        "location": clean_loc,
        "normalizedLocation": norm_loc,
        "latitude": lat,
        "longitude": lon,
        "fogIntensity": payload.fogIntensity,
        "visibilityCategory": payload.visibilityCategory,
        "roadConditions": payload.roadConditions,
        "description": sanitize_text(payload.description, 400),
        "timestamp": now_utc.isoformat(),
        "verificationStatus": status,
        "confirmations": 0,
        "confidenceScore": max(10, min(85, confidence)),
        "isDuplicate": is_duplicate,
        "isSuspicious": is_suspicious,
        "flagReason": flag_reason,
    }
    store.reports.insert(0, report)
    store._persist()

    warning = (
        "A matching report for this location and intensity was submitted within the last 30 minutes."
        if is_duplicate
        else flag_reason
    )
    return {"report": report, "duplicateDetected": is_duplicate, "warning": warning}


@router.post("/reports/{report_id}/confirm", summary="Corroborate a community report")
def confirm_report(report_id: str):
    for item in store.reports:
        if item.get("id") == report_id:
            item["confirmations"] = int(item.get("confirmations", 0)) + 1
            if item["confirmations"] >= 2 and not item.get("isSuspicious"):
                item["verificationStatus"] = "Community Confirmed"
            item["confidenceScore"] = min(95, int(item.get("confidenceScore", 50)) + 12)
            store._persist()
            return {"report": item}
    raise HTTPException(status_code=404, detail="Community report not found.")


@router.get("/alerts", summary="List threshold safety alerts")
def get_alerts(severity: str = Query("ALL", max_length=20)):
    sev = severity.strip().upper()
    alerts = [a for a in store.alerts if sev == "ALL" or a.get("severity") == sev]
    return {"alerts": alerts, "total": len(alerts)}


@router.get("/analytics", summary="Aggregate analytics strictly from recorded observations, reports, and alerts")
def get_analytics():
    intensity_counts = {k: 0 for k in ALLOWED_INTENSITIES}
    for r in store.reports:
        key = r.get("fogIntensity")
        if key in intensity_counts:
            intensity_counts[key] += 1

    risk_counts = {k: 0 for k in ("LOW", "MODERATE", "HIGH", "CRITICAL", "INDETERMINATE")}
    for o in store.observations:
        lvl = o.get("riskLevel")
        if lvl in risk_counts:
            risk_counts[lvl] += 1

    latest_by_loc: Dict[str, Dict[str, Any]] = {}
    for o in store.observations:
        norm = o.get("normalizedLocation", "")
        if norm and norm not in latest_by_loc:
            latest_by_loc[norm] = o

    high_risk = [
        {
            "location": o["location"],
            "riskScore": o["riskScore"],
            "riskLevel": o["riskLevel"],
            "visibilityMeters": o.get("visibilityMeters"),
            "observedAt": o["observedAt"],
        }
        for o in latest_by_loc.values()
        if o.get("riskLevel") in ("HIGH", "CRITICAL") and o.get("riskScore") is not None
    ]
    high_risk.sort(key=lambda x: x["riskScore"], reverse=True)

    trends: Dict[str, Dict[str, int]] = {}
    for r in store.reports:
        day = str(r.get("timestamp", ""))[:10]
        if day:
            trends.setdefault(day, {"reports": 0, "alerts": 0})["reports"] += 1
    for a in store.alerts:
        day = str(a.get("timestamp", ""))[:10]
        if day:
            trends.setdefault(day, {"reports": 0, "alerts": 0})["alerts"] += 1

    return {
        "totalObservations": len(store.observations),
        "totalCommunityReports": len(store.reports),
        "totalAlerts": len(store.alerts),
        "activeAlertsCount": sum(1 for a in store.alerts if a.get("active")),
        "reportsByIntensity": [{"intensity": k, "count": v} for k, v in intensity_counts.items()],
        "riskDistribution": [{"level": k, "count": v} for k, v in risk_counts.items()],
        "highRiskLocations": high_risk[:10],
        "reportingTrends": [{"date": d, **trends[d]} for d in sorted(trends.keys())[-14:]],
        "recentObservations": store.observations[:15],
        "recentAlerts": store.alerts[:10],
        "storageMode": "local-dev-store",
    }


@router.get("/map/reports", summary="Map markers for assessed locations and geolocated community reports")
def get_map_markers():
    markers: List[Dict[str, Any]] = []
    seen = set()
    for o in store.observations:
        norm = o.get("normalizedLocation", "")
        if norm in seen:
            continue
        seen.add(norm)
        markers.append(
            {
                "id": o["id"],
                "type": "weather-assessment",
                "location": o["location"],
                "latitude": o["latitude"],
                "longitude": o["longitude"],
                "riskLevel": o["riskLevel"],
                "riskScore": o.get("riskScore"),
                "visibilityMeters": o.get("visibilityMeters"),
                "temperatureC": o.get("temperatureC"),
                "humidityPct": o.get("humidityPct"),
                "explanation": o.get("explanation", ""),
                "timestamp": o["observedAt"],
                "isStale": o.get("isStale", False),
            }
        )

    intensity_to_risk = {
        "Extremely Dense Fog": "CRITICAL",
        "Dense Fog": "HIGH",
        "Moderate Fog": "MODERATE",
        "Light Fog": "LOW",
    }
    for r in store.reports:
        if r.get("latitude") is None or r.get("longitude") is None:
            continue
        markers.append(
            {
                "id": r["id"],
                "type": "community-report",
                "location": r["location"],
                "latitude": r["latitude"],
                "longitude": r["longitude"],
                "riskLevel": intensity_to_risk.get(r.get("fogIntensity", ""), "MODERATE"),
                "riskScore": None,
                "visibilityMeters": None,
                "temperatureC": None,
                "humidityPct": None,
                "fogIntensity": r.get("fogIntensity"),
                "visibilityCategory": r.get("visibilityCategory"),
                "roadConditions": r.get("roadConditions"),
                "verificationStatus": r.get("verificationStatus"),
                "explanation": r.get("description")
                or f"{r.get('fogIntensity')} reported by community ({r.get('visibilityCategory')}).",
                "timestamp": r["timestamp"],
            }
        )

    return {"markers": markers, "total": len(markers)}


@router.post("/assistant/chat", summary="Rule-based & weather-backed travel safety assistant")
async def assistant_chat(payload: AssistantQueryPayload):
    message = sanitize_text(payload.message, 600)
    if len(message) < 2:
        raise HTTPException(status_code=400, detail="Please enter a question.")

    is_hindi = bool(re.search(r"[\u0900-\u097F]", message)) or any(
        w in message.lower() for w in ("kohra", "dhund", "mausam", "safar", "surakshit")
    )

    route_match = re.search(
        r"\bfrom\s+([A-Za-z][A-Za-z\s.-]{1,35}?)\s+to\s+([A-Za-z][A-Za-z\s.-]{1,35}?)(?:\s+(?:today|tonight|now|tomorrow)\b|[?!.,]|$)",
        message,
        flags=re.IGNORECASE,
    )
    single_match = re.search(
        r"\b(?:in|at|for|around)\s+([A-Za-z][A-Za-z\s.-]{1,35}?)(?:\s+(?:today|tonight|now|weather|fog|risk)\b|[?!.,]|$)",
        message,
        flags=re.IGNORECASE,
    )

    locations: List[str] = []
    is_route = False
    if route_match:
        locations = [route_match.group(1).strip(), route_match.group(2).strip()]
        is_route = True
    elif single_match and single_match.group(1).strip().lower() not in (
        "dense fog",
        "fog",
        "extremely low visibility",
        "low visibility",
    ):
        locations = [single_match.group(1).strip()]
    elif payload.location and payload.location.strip():
        locations = [payload.location.strip()]

    assessments = []
    notices = []
    recs = []
    if is_route:
        notices.append(
            "Live mid-route highway visibility is unavailable. Guidance is based strictly on endpoint Open-Meteo conditions."
        )

    for loc in locations[:2]:
        try:
            weather = await weather_service.fetch_weather_by_location_name(loc)
            risk = calculate_fog_risk(weather)
            loc_recs = generate_safety_recommendations(weather, risk)
            store.record_observation(weather, risk)
            if not recs:
                recs = [r.model_dump() for r in loc_recs]
            assessments.append(
                {
                    "location": weather.location.display_name,
                    "weather": weather.model_dump(),
                    "risk": risk.model_dump(),
                }
            )
        except WeatherServiceError as exc:
            notices.append(f"Could not fetch live weather for '{loc}': {exc.message}")
            assessments.append({"location": loc, "weather": None, "risk": None})

    lines = []
    if is_hindi:
        lines.append("मौजूदा मौसम और कोहरे के जोखिम का आकलन:")
        for a in assessments:
            if a["weather"] and a["risk"]:
                vis = a["weather"]["visibility_meters"]
                vis_str = f"{vis:.0f} m" if vis is not None else "उपलब्ध नहीं"
                lines.append(
                    f"• {a['location']}: जोखिम {a['risk']['risk_score']}/100 ({a['risk']['risk_category']}), दृश्यता {vis_str}, तापमान {a['weather']['temperature_c']}°C, नमी {a['weather']['relative_humidity_pct']}%।"
                )
        lines.append("\nसुरक्षा सुझाव: गति कम रखें, लो-बीम हेडलाइट का उपयोग करें, और हैज़र्ड लाइट चलाकर वाहन न चलाएं।")
    else:
        if assessments:
            lines.append("Live Open-Meteo Weather & Fog Risk Assessment:")
            for a in assessments:
                if a["weather"] and a["risk"]:
                    vis = a["weather"]["visibility_meters"]
                    vis_str = (
                        f"{vis / 1000:.1f} km" if vis is not None and vis >= 1000 else f"{round(vis)} m" if vis is not None else "Unavailable"
                    )
                    lines.append(
                        f"• {a['location']}: Risk {a['risk']['risk_score']}/100 ({a['risk']['risk_category']}) — Visibility {vis_str}, Temp {a['weather']['temperature_c']}°C, Humidity {a['weather']['relative_humidity_pct']}%."
                    )
                else:
                    lines.append(f"• {a['location']}: Live weather unavailable.")
        else:
            lines.append(
                'Mention a city or route (for example, "Deoghar" or "from Deoghar to Bhagalpur") for live Open-Meteo assessment.'
            )
        if notices:
            lines.append("\nData Limitations:\n" + "\n".join(f"• {n}" for n in notices))
        lines.append(
            "\nNote: FogGuard AI provides estimated fog-risk indicators, not official meteorological warnings or travel safety guarantees."
        )

    return {
        "reply": "\n".join(lines),
        "language": "hi" if is_hindi else "en",
        "provider": "deterministic-rules-engine",
        "providerLabel": "FastAPI Deterministic Risk & Safety Engine",
        "isFallbackProvider": False,
        "locationsAnalyzed": [a["location"] for a in assessments],
        "assessments": assessments,
        "unavailableDataNotices": notices,
        "recommendations": recs,
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }
