"""Mocked unit & API integration tests for FogGuard AI FastAPI backend.

No live external Open-Meteo network calls are made during tests.
"""

from __future__ import annotations

import asyncio
from typing import Any, Dict, List

import httpx
import pytest
from fastapi.testclient import TestClient

from app.main import app, limiter
from app.models.weather import GeoLocationModel, WeatherDataModel
from app.services.recommendation_service import generate_safety_recommendations
from app.services.risk_engine import calculate_fog_risk, classify_risk_score
from app.services.weather_service import weather_service


def make_geo(name: str = "Deoghar", lat: float = 24.48, lon: float = 86.70) -> GeoLocationModel:
    return GeoLocationModel(
        name=name,
        admin1="Jharkhand",
        country="India",
        latitude=lat,
        longitude=lon,
        timezone="Asia/Kolkata",
        display_name=f"{name}, Jharkhand, India",
    )


def make_weather_model(
    *,
    temperature_c: float | None = 12.0,
    relative_humidity_pct: float | None = 70.0,
    dew_point_c: float | None = 6.0,
    dew_point_spread_c: float | None = 6.0,
    visibility_meters: float | None = 10000.0,
    wind_speed_kmh: float | None = 14.0,
    wind_gusts_kmh: float | None = 20.0,
    precipitation_mm: float | None = 0.0,
    cloud_cover_pct: float | None = 20.0,
    pressure_hpa: float | None = 1015.0,
    weather_code: int | None = 1,
    is_stale: bool = False,
) -> WeatherDataModel:
    return WeatherDataModel(
        location=make_geo(),
        observed_at="2026-01-15T06:00",
        fetched_at="2026-01-15T00:30:00+00:00",
        source="Open-Meteo",
        data_status="current",
        is_stale=is_stale,
        temperature_c=temperature_c,
        relative_humidity_pct=relative_humidity_pct,
        dew_point_c=dew_point_c,
        dew_point_spread_c=dew_point_spread_c,
        visibility_meters=visibility_meters,
        wind_speed_kmh=wind_speed_kmh,
        wind_direction_deg=90.0,
        wind_direction_cardinal="E",
        wind_gusts_kmh=wind_gusts_kmh,
        precipitation_mm=precipitation_mm,
        cloud_cover_pct=cloud_cover_pct,
        pressure_hpa=pressure_hpa,
        weather_code=weather_code,
        condition_label="Fog" if weather_code in (45, 48) else "Mainly clear",
        is_day=True,
        missing_parameters=[],
        hourly_trend=[],
    )


def build_open_meteo_forecast_payload(
    *,
    temp: float | None = 7.2,
    humidity: float | None = 97.0,
    dew_point: float | None = 6.7,
    visibility: float | None = 180.0,
    wind_speed: float | None = 3.2,
    wind_dir: float | None = 45.0,
    wind_gusts: float | None = 6.5,
    precipitation: float | None = 0.0,
    cloud_cover: float | None = 100.0,
    pressure: float | None = 1018.4,
    weather_code: int | None = 45,
) -> Dict[str, Any]:
    return {
        "timezone": "Asia/Kolkata",
        "current": {
            "time": "2026-01-15T06:00",
            "temperature_2m": temp,
            "relative_humidity_2m": humidity,
            "dew_point_2m": dew_point,
            "precipitation": precipitation,
            "cloud_cover": cloud_cover,
            "surface_pressure": pressure,
            "wind_speed_10m": wind_speed,
            "wind_direction_10m": wind_dir,
            "wind_gusts_10m": wind_gusts,
            "weather_code": weather_code,
            "is_day": 0,
        },
        "hourly": {
            "time": ["2026-01-15T06:00", "2026-01-15T07:00"],
            "temperature_2m": [temp, temp],
            "relative_humidity_2m": [humidity, humidity],
            "dew_point_2m": [dew_point, dew_point],
            "visibility": [visibility, visibility],
            "precipitation": [precipitation, precipitation],
            "cloud_cover": [cloud_cover, cloud_cover],
            "surface_pressure": [pressure, pressure],
            "wind_speed_10m": [wind_speed, wind_speed],
            "wind_direction_10m": [wind_dir, wind_dir],
            "wind_gusts_10m": [wind_gusts, wind_gusts],
            "weather_code": [weather_code, weather_code],
        },
    }


@pytest.fixture(autouse=True)
def reset_state():
    weather_service.clear_cache()
    limiter._buckets.clear()
    yield
    weather_service.clear_cache()
    limiter._buckets.clear()


# --- 1. Health Endpoint ---

def test_health_endpoint():
    client = TestClient(app)
    res = client.get("/api/health")
    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "ok"
    assert body["integrations"]["weather"]["provider"] == "Open-Meteo"
    assert body["integrations"]["risk_engine"]["status"] == "active"


def test_config_safe_defaults_without_secrets(monkeypatch):
    from app.config import _env_float, _env_int, _env_str, settings

    assert settings.backend_host == "127.0.0.1"
    assert settings.backend_port == 8000
    assert settings.open_meteo_timeout_seconds > 0
    assert settings.weather_cache_ttl_seconds > 0
    assert settings.rate_limit_window_seconds > 0
    assert settings.rate_limit_max_requests > 0

    monkeypatch.setenv("OPEN_METEO_TIMEOUT", "")
    monkeypatch.setenv("WEATHER_CACHE_TTL", "invalid")
    monkeypatch.setenv("BACKEND_HOST", "   ")
    assert _env_str("BACKEND_HOST", "127.0.0.1") == "127.0.0.1"
    assert _env_float("OPEN_METEO_TIMEOUT", 8.0) == 8.0
    assert _env_int("WEATHER_CACHE_TTL", 600) == 600


# --- 2. Open-Meteo Geocoding & Weather Parsing + Caching (Mocked Transport) ---

def test_weather_service_geocoding_parsing_and_caching():
    calls: List[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        calls.append(request.url.host)
        if "geocoding-api.open-meteo.com" in str(request.url):
            return httpx.Response(
                200,
                json={
                    "results": [
                        {
                            "name": "Deoghar",
                            "admin1": "Jharkhand",
                            "country": "India",
                            "latitude": 24.4829,
                            "longitude": 86.6961,
                            "timezone": "Asia/Kolkata",
                        }
                    ]
                },
            )
        return httpx.Response(200, json=build_open_meteo_forecast_payload())

    transport = httpx.MockTransport(handler)

    async def scenario():
        first = await weather_service.fetch_weather_by_location_name("Deoghar", transport=transport)
        assert first.data_status == "current"
        assert first.is_stale is False
        assert first.location.name == "Deoghar"
        assert first.visibility_meters == 180.0
        assert first.dew_point_spread_c == 0.5
        assert first.wind_direction_cardinal == "NE"
        assert first.condition_label == "Fog"
        assert len(calls) == 2

        # Second call within TTL must hit cache without making extra HTTP calls
        second = await weather_service.fetch_weather_by_location_name("Deoghar", transport=transport)
        assert second.data_status == "cached"
        assert second.is_stale is False
        assert len(calls) == 2

    asyncio.run(scenario())


# --- 3. Deterministic Risk Scoring Across All Risk Levels ---

def test_deterministic_risk_categories():
    assert classify_risk_score(0) == "LOW"
    assert classify_risk_score(24) == "LOW"
    assert classify_risk_score(25) == "MODERATE"
    assert classify_risk_score(49) == "MODERATE"
    assert classify_risk_score(50) == "HIGH"
    assert classify_risk_score(74) == "HIGH"
    assert classify_risk_score(75) == "CRITICAL"
    assert classify_risk_score(100) == "CRITICAL"

    low_weather = make_weather_model(
        temperature_c=20.0,
        relative_humidity_pct=45.0,
        dew_point_c=7.0,
        dew_point_spread_c=13.0,
        visibility_meters=12000.0,
        wind_speed_kmh=18.0,
        precipitation_mm=0.0,
        weather_code=0,
    )
    low_risk = calculate_fog_risk(low_weather)
    assert low_risk.risk_category == "LOW"
    assert low_risk.risk_score is not None and 0 <= low_risk.risk_score <= 24

    moderate_weather = make_weather_model(
        temperature_c=9.0,
        relative_humidity_pct=86.0,
        dew_point_c=6.5,
        dew_point_spread_c=2.5,
        visibility_meters=1800.0,
        wind_speed_kmh=8.0,
        precipitation_mm=0.0,
        weather_code=2,
    )
    moderate_risk = calculate_fog_risk(moderate_weather)
    assert moderate_risk.risk_category == "MODERATE"
    assert moderate_risk.risk_score is not None and 25 <= moderate_risk.risk_score <= 49

    high_weather = make_weather_model(
        temperature_c=6.0,
        relative_humidity_pct=92.0,
        dew_point_c=4.5,
        dew_point_spread_c=1.5,
        visibility_meters=420.0,
        wind_speed_kmh=6.0,
        precipitation_mm=0.0,
        weather_code=45,
    )
    high_risk = calculate_fog_risk(high_weather)
    assert high_risk.risk_category == "HIGH"
    assert high_risk.risk_score is not None and 50 <= high_risk.risk_score <= 74

    critical_weather = make_weather_model(
        temperature_c=1.5,
        relative_humidity_pct=98.0,
        dew_point_c=1.2,
        dew_point_spread_c=0.3,
        visibility_meters=110.0,
        wind_speed_kmh=2.0,
        precipitation_mm=0.3,
        weather_code=48,
    )
    critical_risk = calculate_fog_risk(critical_weather)
    assert critical_risk.risk_category == "CRITICAL"
    assert critical_risk.risk_score is not None and 75 <= critical_risk.risk_score <= 100


# --- 4. Missing Weather Parameters Guardrail ---

def test_missing_parameters_never_treated_as_zero():
    # Essential parameters missing -> INDETERMINATE with risk_score=None (not LOW=0)
    insufficient = make_weather_model(
        temperature_c=10.0,
        relative_humidity_pct=None,
        dew_point_c=None,
        dew_point_spread_c=None,
        visibility_meters=None,
        wind_speed_kmh=5.0,
        precipitation_mm=None,
        weather_code=None,
    )
    result = calculate_fog_risk(insufficient)
    assert result.risk_category == "INDETERMINATE"
    assert result.risk_score is None
    assert result.data_sufficient is False
    assert len(result.missing_parameters) >= 4

    # Partial missing (visibility missing, but humidity + dew point present) excludes visibility safely
    partial = make_weather_model(
        temperature_c=4.0,
        relative_humidity_pct=96.0,
        dew_point_c=3.5,
        dew_point_spread_c=0.5,
        visibility_meters=None,
        wind_speed_kmh=3.0,
        precipitation_mm=0.0,
        weather_code=3,
    )
    partial_risk = calculate_fog_risk(partial)
    assert partial_risk.data_sufficient is True
    assert partial_risk.risk_score is not None
    assert "Visibility measurement unavailable" in partial_risk.missing_parameters
    assert partial_risk.confidence == "MEDIUM"


# --- 5. High Humidity + Clear Visibility Guardrail ---

def test_high_humidity_alone_does_not_confirm_fog():
    humid_clear = make_weather_model(
        temperature_c=18.0,
        relative_humidity_pct=96.0,
        dew_point_c=17.4,
        dew_point_spread_c=0.6,
        visibility_meters=10000.0,
        wind_speed_kmh=4.0,
        precipitation_mm=0.0,
        weather_code=1,
    )
    risk = calculate_fog_risk(humid_clear)
    assert risk.risk_score is not None and risk.risk_score < 50
    assert risk.risk_category in ("LOW", "MODERATE")
    assert "does not confirm active fog" in risk.explanation.lower()


# --- 6. Rule-Based Safety Recommendations ---

def test_safety_recommendations_for_every_risk_level():
    for cat, kwargs in [
        ("LOW", {"visibility_meters": 12000.0, "relative_humidity_pct": 45.0, "dew_point_spread_c": 12.0, "temperature_c": 20.0, "wind_speed_kmh": 18.0, "weather_code": 0}),
        ("MODERATE", {"visibility_meters": 1600.0, "relative_humidity_pct": 88.0, "dew_point_spread_c": 2.4, "temperature_c": 8.0, "wind_speed_kmh": 7.0, "weather_code": 2}),
        ("HIGH", {"visibility_meters": 400.0, "relative_humidity_pct": 92.0, "dew_point_spread_c": 1.5, "temperature_c": 5.0, "wind_speed_kmh": 5.5, "weather_code": 45}),
        ("CRITICAL", {"visibility_meters": 100.0, "relative_humidity_pct": 99.0, "dew_point_spread_c": 0.2, "temperature_c": 1.0, "wind_speed_kmh": 2.0, "weather_code": 48}),
    ]:
        w = make_weather_model(**kwargs)
        r = calculate_fog_risk(w)
        assert r.risk_category == cat
        recs = generate_safety_recommendations(w, r)
        assert len(recs) >= 2
        joined = " ".join(f"{item.title} {item.detail}".lower() for item in recs)
        # Safety check: never advise driving with hazard flashers on
        assert "turn on hazard lights" not in joined


# --- 7. API Endpoints: /api/weather, /api/weather/coordinates, /api/risk, /api/assessment ---

def test_api_weather_risk_and_assessment_routes(monkeypatch):
    async def fake_fetch_by_name(location_name: str, transport=None) -> WeatherDataModel:
        assert location_name == "Deoghar"
        return make_weather_model(
            temperature_c=6.5,
            relative_humidity_pct=96.0,
            dew_point_c=6.0,
            dew_point_spread_c=0.5,
            visibility_meters=160.0,
            wind_speed_kmh=3.0,
            precipitation_mm=0.0,
            weather_code=45,
        )

    async def fake_fetch_by_coords(geo: GeoLocationModel, transport=None) -> WeatherDataModel:
        return make_weather_model(
            temperature_c=16.0,
            relative_humidity_pct=55.0,
            dew_point_c=7.0,
            dew_point_spread_c=9.0,
            visibility_meters=15000.0,
            wind_speed_kmh=14.0,
            precipitation_mm=0.0,
            weather_code=0,
        ).model_copy(update={"location": geo})

    monkeypatch.setattr(weather_service, "fetch_weather_by_location_name", fake_fetch_by_name)
    monkeypatch.setattr(weather_service, "fetch_weather_by_coordinates", fake_fetch_by_coords)

    client = TestClient(app)

    w_res = client.get("/api/weather", params={"location": "Deoghar"})
    assert w_res.status_code == 200
    assert w_res.json()["visibility_meters"] == 160.0
    assert w_res.json()["data_status"] == "current"

    c_res = client.get(
        "/api/weather/coordinates",
        params={"latitude": 24.48, "longitude": 86.70, "label": "Deoghar"},
    )
    assert c_res.status_code == 200
    assert c_res.json()["location"]["display_name"] == "Deoghar"

    r_res = client.get("/api/risk", params={"location": "Deoghar"})
    assert r_res.status_code == 200
    r_json = r_res.json()
    assert r_json["risk"]["risk_category"] == "CRITICAL"
    assert r_json["risk"]["risk_score"] >= 75

    a_res = client.post("/api/assessment", json={"location": "Deoghar"})
    assert a_res.status_code == 200
    a_json = a_res.json()
    assert a_json["data_timestamp"] == "2026-01-15T06:00"
    assert a_json["data_status"] == "current"
    assert "not an official meteorological warning" in a_json["disclaimer"].lower()
    assert len(a_json["recommendations"]) >= 3


# --- 8. Invalid Location & External API Failure Handling ---

def test_invalid_location_and_upstream_failure(monkeypatch):
    def empty_geocode_handler(_request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json={"results": []})

    empty_transport = httpx.MockTransport(empty_geocode_handler)

    async def fake_search_empty(query: str, limit: int = 1, transport=None):
        return await type(weather_service).search_locations(
            weather_service, query, limit=limit, transport=empty_transport
        )

    monkeypatch.setattr(weather_service, "search_locations", fake_search_empty)

    client = TestClient(app)
    res_404 = client.get("/api/weather", params={"location": "AtlantisUnknownCityXYZ"})
    assert res_404.status_code == 404
    assert res_404.json()["error"] == "HTTP_ERROR"

    # Short invalid query triggers 422 validation error
    res_422 = client.get("/api/weather", params={"location": "A"})
    assert res_422.status_code == 422
    assert res_422.json()["error"] == "VALIDATION_ERROR"


def test_upstream_500_raises_502_when_uncached_and_serves_stale_when_cached():
    def failing_handler(_request: httpx.Request) -> httpx.Response:
        return httpx.Response(503, text="Service Unavailable")

    failing_transport = httpx.MockTransport(failing_handler)
    geo = make_geo("Patna", 25.59, 85.13)

    from app.services.weather_service import WeatherServiceError

    async def scenario():
        # Uncached upstream failure raises 502 WeatherServiceError
        with pytest.raises(WeatherServiceError) as exc_info:
            await weather_service.fetch_weather_by_coordinates(geo, transport=failing_transport)
        assert exc_info.value.status_code == 502

        # Populate cache then simulate expired TTL + upstream failure -> returns stale cached data
        def ok_handler(_request: httpx.Request) -> httpx.Response:
            return httpx.Response(200, json=build_open_meteo_forecast_payload(visibility=450.0))

        fresh = await weather_service.fetch_weather_by_coordinates(
            geo, transport=httpx.MockTransport(ok_handler)
        )
        assert fresh.data_status == "current"
        assert fresh.is_stale is False

        # Force cache entry expiration
        cache_key = f"{geo.latitude:.3f},{geo.longitude:.3f}"
        old_ts, cached_model = weather_service._weather_cache[cache_key]
        weather_service._weather_cache[cache_key] = (old_ts - 99999, cached_model)

        stale = await weather_service.fetch_weather_by_coordinates(geo, transport=failing_transport)
        assert stale.data_status == "cached"
        assert stale.is_stale is True
        assert stale.stale_reason is not None
        assert stale.visibility_meters == 450.0

    asyncio.run(scenario())
