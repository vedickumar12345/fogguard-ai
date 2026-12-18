"""Weather intelligence routes (city search, location weather, coordinate weather)."""

from __future__ import annotations

from fastapi import APIRouter, HTTPException, Query

from app.models.weather import GeocodeSearchResponse, GeoLocationModel, WeatherDataModel
from app.services.community_store import sanitize_text
from app.services.weather_service import WeatherServiceError, weather_service

router = APIRouter(prefix="/api", tags=["Weather Intelligence"])


@router.get(
    "/geocode",
    response_model=GeocodeSearchResponse,
    summary="Search cities via Open-Meteo Geocoding",
)
async def geocode_city(
    q: str = Query(..., min_length=2, max_length=80, description="City or locality name"),
    limit: int = Query(6, ge=1, le=10),
):
    cleaned = sanitize_text(q, 80)
    if len(cleaned) < 2:
        raise HTTPException(status_code=400, detail="Search query must be at least 2 characters.")
    try:
        results = await weather_service.search_locations(cleaned, limit=limit)
        return GeocodeSearchResponse(query=cleaned, results=results)
    except WeatherServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc


@router.get(
    "/weather",
    response_model=WeatherDataModel,
    summary="Get live weather intelligence by city name",
)
async def get_weather_by_location(
    location: str = Query(..., min_length=2, max_length=120, description="City name (e.g. Deoghar)"),
):
    cleaned = sanitize_text(location, 120)
    if len(cleaned) < 2:
        raise HTTPException(status_code=400, detail="Provide a valid location name.")
    try:
        return await weather_service.fetch_weather_by_location_name(cleaned)
    except WeatherServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc


@router.get(
    "/weather/coordinates",
    response_model=WeatherDataModel,
    summary="Get live weather intelligence by latitude and longitude",
)
async def get_weather_by_coordinates(
    latitude: float = Query(..., ge=-90.0, le=90.0),
    longitude: float = Query(..., ge=-180.0, le=180.0),
    label: str = Query("", max_length=120),
):
    clean_label = sanitize_text(label, 120)
    display_name = clean_label or f"Coordinates ({latitude:.3f}, {longitude:.3f})"
    geo = GeoLocationModel(
        name=clean_label or f"{latitude:.2f}, {longitude:.2f}",
        latitude=latitude,
        longitude=longitude,
        display_name=display_name,
    )
    try:
        return await weather_service.fetch_weather_by_coordinates(geo)
    except WeatherServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc
