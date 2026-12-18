"""Deterministic fog risk calculation & combined assessment routes."""

from __future__ import annotations

from typing import Optional
from fastapi import APIRouter, HTTPException, Query

from app.models.risk import (
    AssessmentRequestModel,
    AssessmentResponseModel,
    RiskEndpointResponse,
)
from app.models.weather import GeoLocationModel
from app.services.community_store import sanitize_text, store
from app.services.recommendation_service import generate_safety_recommendations
from app.services.risk_engine import calculate_fog_risk
from app.services.weather_service import WeatherServiceError, weather_service

router = APIRouter(prefix="/api", tags=["Fog Risk & Assessment"])


@router.get(
    "/risk",
    response_model=RiskEndpointResponse,
    summary="Calculate deterministic fog risk for a city or coordinates",
)
async def get_fog_risk(
    location: Optional[str] = Query(None, min_length=2, max_length=120),
    latitude: Optional[float] = Query(None, ge=-90.0, le=90.0),
    longitude: Optional[float] = Query(None, ge=-180.0, le=180.0),
    label: str = Query("", max_length=120),
):
    clean_location = sanitize_text(location, 120)
    clean_label = sanitize_text(label, 120)

    if not clean_location and (latitude is None or longitude is None):
        raise HTTPException(
            status_code=400,
            detail="Provide either 'location' or both 'latitude' and 'longitude'.",
        )

    try:
        if latitude is not None and longitude is not None:
            geo = GeoLocationModel(
                name=clean_label or clean_location or f"{latitude:.2f}, {longitude:.2f}",
                latitude=latitude,
                longitude=longitude,
                display_name=clean_label or clean_location or f"Coordinates ({latitude:.3f}, {longitude:.3f})",
            )
            weather = await weather_service.fetch_weather_by_coordinates(geo)
        else:
            weather = await weather_service.fetch_weather_by_location_name(clean_location)

        risk = calculate_fog_risk(weather)
        return RiskEndpointResponse(weather=weather, risk=risk)
    except WeatherServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc


@router.post(
    "/assessment",
    response_model=AssessmentResponseModel,
    summary="Run full weather + fog risk + safety recommendation assessment",
)
async def post_full_assessment(payload: AssessmentRequestModel):
    clean_location = sanitize_text(payload.location, 120)
    clean_label = sanitize_text(payload.label, 120)

    if not clean_location and (payload.latitude is None or payload.longitude is None):
        raise HTTPException(
            status_code=400,
            detail="Provide either a city 'location' or both 'latitude' and 'longitude'.",
        )

    try:
        if payload.latitude is not None and payload.longitude is not None:
            geo = GeoLocationModel(
                name=clean_label or clean_location or f"{payload.latitude:.2f}, {payload.longitude:.2f}",
                latitude=payload.latitude,
                longitude=payload.longitude,
                display_name=clean_label
                or clean_location
                or f"Current Location ({payload.latitude:.3f}, {payload.longitude:.3f})",
            )
            weather = await weather_service.fetch_weather_by_coordinates(geo)
        else:
            weather = await weather_service.fetch_weather_by_location_name(clean_location)

        risk = calculate_fog_risk(weather)
        recommendations = generate_safety_recommendations(weather, risk)

        store.record_observation(weather, risk)
        store.evaluate_and_add_alerts(weather, risk, [r.title for r in recommendations])

        return AssessmentResponseModel(
            location=weather.location,
            weather=weather,
            risk=risk,
            recommendations=recommendations,
            data_timestamp=weather.observed_at,
            data_status=weather.data_status,
            disclaimer=risk.disclaimer,
        )
    except WeatherServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc
