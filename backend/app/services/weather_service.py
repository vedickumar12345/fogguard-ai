"""Open-Meteo live weather & geocoding client with timeout, retries, TTL caching, and validation."""

from __future__ import annotations

import asyncio
from datetime import datetime, timedelta, timezone
import time
from typing import Any, Dict, List, Optional, Tuple

import httpx

from app.config import logger, settings
from app.models.weather import (
    GeoLocationModel,
    HourlyWeatherPointModel,
    WeatherDataModel,
)

GEOCODING_URL = "https://geocoding-api.open-meteo.com/v1/search"
FORECAST_URL = "https://api.open-meteo.com/v1/forecast"

WMO_WEATHER_LABELS: Dict[int, str] = {
    0: "Clear sky",
    1: "Mainly clear",
    2: "Partly cloudy",
    3: "Overcast",
    45: "Fog",
    48: "Depositing rime fog",
    51: "Light drizzle",
    53: "Moderate drizzle",
    55: "Dense drizzle",
    56: "Light freezing drizzle",
    57: "Dense freezing drizzle",
    61: "Slight rain",
    63: "Moderate rain",
    65: "Heavy rain",
    66: "Light freezing rain",
    67: "Heavy freezing rain",
    71: "Slight snowfall",
    73: "Moderate snowfall",
    75: "Heavy snowfall",
    77: "Snow grains",
    80: "Slight rain showers",
    81: "Moderate rain showers",
    82: "Violent rain showers",
    85: "Slight snow showers",
    86: "Heavy snow showers",
    95: "Thunderstorm",
    96: "Thunderstorm with slight hail",
    99: "Thunderstorm with heavy hail",
}

CARDINAL_DIRECTIONS = (
    "N", "NNE", "NE", "ENE",
    "E", "ESE", "SE", "SSE",
    "S", "SSW", "SW", "WSW",
    "W", "WNW", "NW", "NNW",
)


class WeatherServiceError(Exception):
    """Domain error raised when geocoding or weather retrieval fails."""

    def __init__(self, message: str, status_code: int = 502) -> None:
        super().__init__(message)
        self.message = message
        self.status_code = status_code


def decode_wmo_code(code: Optional[int]) -> str:
    if code is None:
        return "Unavailable"
    return WMO_WEATHER_LABELS.get(code, f"Weather code {code}")


def degrees_to_cardinal(deg: Optional[float]) -> Optional[str]:
    if deg is None:
        return None
    idx = round((deg % 360) / 22.5) % 16
    return CARDINAL_DIRECTIONS[idx]


def _as_float(value: Any) -> Optional[float]:
    if value is None or isinstance(value, bool):
        return None
    try:
        num = float(value)
        return num if num == num else None  # guard NaN
    except (TypeError, ValueError):
        return None


def _as_int(value: Any) -> Optional[int]:
    if value is None or isinstance(value, bool):
        return None
    try:
        return int(value)
    except (TypeError, ValueError):
        return None


class OpenMeteoWeatherService:
    """Async weather service with retry handling and TTL caching."""

    def __init__(self) -> None:
        self._weather_cache: Dict[str, Tuple[float, WeatherDataModel]] = {}
        self._geocode_cache: Dict[str, Tuple[float, List[GeoLocationModel]]] = {}

    def clear_cache(self) -> None:
        self._weather_cache.clear()
        self._geocode_cache.clear()

    async def _get_json_with_retry(
        self,
        url: str,
        params: Dict[str, Any],
        transport: Optional[httpx.AsyncBaseTransport] = None,
    ) -> Dict[str, Any]:
        last_error: Optional[Exception] = None
        attempts = max(1, settings.open_meteo_max_retries + 1)

        async with httpx.AsyncClient(
            timeout=settings.open_meteo_timeout_seconds,
            transport=transport,
        ) as client:
            for attempt in range(attempts):
                try:
                    response = await client.get(
                        url,
                        params=params,
                        headers={"Accept": "application/json", "User-Agent": "FogGuardAI/2.0"},
                    )
                    if response.status_code >= 500:
                        raise WeatherServiceError(
                            f"Open-Meteo upstream error (HTTP {response.status_code})",
                            status_code=502,
                        )
                    if response.status_code >= 400:
                        raise WeatherServiceError(
                            f"Open-Meteo rejected request (HTTP {response.status_code})",
                            status_code=400,
                        )
                    return response.json()
                except (httpx.TimeoutException, httpx.RequestError, WeatherServiceError) as exc:
                    last_error = exc
                    if isinstance(exc, WeatherServiceError) and exc.status_code < 500:
                        raise
                    if attempt < attempts - 1:
                        await asyncio.sleep(0.25 * (2**attempt))

        logger.warning("Open-Meteo request failed after %d attempt(s): %s", attempts, last_error)
        raise WeatherServiceError(
            f"Weather data temporarily unavailable from Open-Meteo ({last_error}).",
            status_code=502,
        )

    async def search_locations(
        self,
        query: str,
        limit: int = 6,
        transport: Optional[httpx.AsyncBaseTransport] = None,
    ) -> List[GeoLocationModel]:
        cleaned = query.strip()
        if len(cleaned) < 2:
            return []

        cache_key = f"{cleaned.lower()}::{limit}"
        now_mono = time.monotonic()
        cached = self._geocode_cache.get(cache_key)
        if cached and (now_mono - cached[0]) < settings.weather_cache_ttl_seconds * 3:
            return cached[1]

        payload = await self._get_json_with_retry(
            GEOCODING_URL,
            {
                "name": cleaned,
                "count": min(max(limit, 1), 10),
                "language": "en",
                "format": "json",
            },
            transport=transport,
        )

        results: List[GeoLocationModel] = []
        for item in payload.get("results") or []:
            name = item.get("name")
            lat = _as_float(item.get("latitude"))
            lon = _as_float(item.get("longitude"))
            if not name or lat is None or lon is None:
                continue
            parts = [p for p in (name, item.get("admin1"), item.get("country")) if p]
            results.append(
                GeoLocationModel(
                    name=str(name),
                    admin1=item.get("admin1"),
                    country=item.get("country"),
                    latitude=lat,
                    longitude=lon,
                    timezone=item.get("timezone"),
                    display_name=", ".join(parts),
                )
            )

        self._geocode_cache[cache_key] = (now_mono, results)
        return results

    async def fetch_weather_by_coordinates(
        self,
        location: GeoLocationModel,
        transport: Optional[httpx.AsyncBaseTransport] = None,
    ) -> WeatherDataModel:
        cache_key = f"{location.latitude:.3f},{location.longitude:.3f}"
        now_mono = time.monotonic()
        cached_entry = self._weather_cache.get(cache_key)

        if cached_entry and (now_mono - cached_entry[0]) < settings.weather_cache_ttl_seconds:
            cached_model = cached_entry[1].model_copy(
                update={
                    "location": location,
                    "data_status": "cached",
                    "is_stale": False,
                    "stale_reason": None,
                }
            )
            return cached_model

        params = {
            "latitude": f"{location.latitude:.4f}",
            "longitude": f"{location.longitude:.4f}",
            "current": (
                "temperature_2m,relative_humidity_2m,dew_point_2m,precipitation,"
                "cloud_cover,surface_pressure,pressure_msl,wind_speed_10m,"
                "wind_direction_10m,wind_gusts_10m,weather_code,is_day"
            ),
            "hourly": (
                "temperature_2m,relative_humidity_2m,dew_point_2m,visibility,"
                "precipitation,cloud_cover,surface_pressure,wind_speed_10m,"
                "wind_direction_10m,wind_gusts_10m,weather_code"
            ),
            "forecast_days": 2,
            "timezone": "auto",
        }

        try:
            raw = await self._get_json_with_retry(FORECAST_URL, params, transport=transport)
            normalized = self._normalize_forecast_response(raw, location)
            self._weather_cache[cache_key] = (now_mono, normalized)
            return normalized
        except WeatherServiceError as exc:
            if cached_entry:
                stale_model = cached_entry[1].model_copy(
                    update={
                        "location": location,
                        "data_status": "cached",
                        "is_stale": True,
                        "stale_reason": (
                            f"Live Open-Meteo refresh failed ({exc.message}). "
                            "Serving last cached observation."
                        ),
                    }
                )
                return stale_model
            raise

    async def fetch_weather_by_location_name(
        self,
        location_name: str,
        transport: Optional[httpx.AsyncBaseTransport] = None,
    ) -> WeatherDataModel:
        matches = await self.search_locations(location_name, limit=1, transport=transport)
        if not matches:
            raise WeatherServiceError(
                f"Location '{location_name.strip()}' could not be resolved via Open-Meteo Geocoding.",
                status_code=404,
            )
        return await self.fetch_weather_by_coordinates(matches[0], transport=transport)

    def _normalize_forecast_response(
        self,
        raw: Dict[str, Any],
        location: GeoLocationModel,
    ) -> WeatherDataModel:
        current = raw.get("current") or {}
        hourly = raw.get("hourly") or {}
        times: List[str] = hourly.get("time") or []

        current_time = current.get("time")
        hour_idx = -1
        if isinstance(current_time, str) and times:
            prefix = current_time[:13]
            hour_idx = next((i for i, t in enumerate(times) if str(t).startswith(prefix)), 0)
        elif times:
            hour_idx = 0

        def hourly_at(field: str, idx: int) -> Optional[float]:
            arr = hourly.get(field)
            if not isinstance(arr, list) or idx < 0 or idx >= len(arr):
                return None
            return _as_float(arr[idx])

        temp_c = _as_float(current.get("temperature_2m"))
        humidity_pct = _as_float(current.get("relative_humidity_2m"))
        dew_point_c = _as_float(current.get("dew_point_2m"))
        wind_speed_kmh = _as_float(current.get("wind_speed_10m"))
        wind_dir_deg = _as_float(current.get("wind_direction_10m"))
        wind_gusts_kmh = _as_float(current.get("wind_gusts_10m"))
        precipitation_mm = _as_float(current.get("precipitation"))
        cloud_cover_pct = _as_float(current.get("cloud_cover"))
        pressure_hpa = _as_float(current.get("surface_pressure")) or _as_float(
            current.get("pressure_msl")
        )
        weather_code = _as_int(current.get("weather_code"))
        is_day_raw = _as_int(current.get("is_day"))
        is_day = (is_day_raw == 1) if is_day_raw is not None else None

        visibility_meters = hourly_at("visibility", hour_idx)

        dew_spread_c = (
            round(temp_c - dew_point_c, 1)
            if (temp_c is not None and dew_point_c is not None)
            else None
        )

        missing_parameters: List[str] = []
        if visibility_meters is None:
            missing_parameters.append("visibility")
        if humidity_pct is None:
            missing_parameters.append("relative_humidity")
        if temp_c is None:
            missing_parameters.append("temperature")
        if dew_point_c is None:
            missing_parameters.append("dew_point")
        if wind_speed_kmh is None:
            missing_parameters.append("wind_speed")
        if precipitation_mm is None:
            missing_parameters.append("precipitation")
        if cloud_cover_pct is None:
            missing_parameters.append("cloud_cover")
        if pressure_hpa is None:
            missing_parameters.append("pressure")

        start_idx = max(0, hour_idx)
        hourly_trend: List[HourlyWeatherPointModel] = []
        for idx in range(start_idx, min(start_idx + 12, len(times))):
            code_arr = hourly.get("weather_code")
            h_code = (
                _as_int(code_arr[idx])
                if isinstance(code_arr, list) and idx < len(code_arr)
                else None
            )
            hourly_trend.append(
                HourlyWeatherPointModel(
                    time=str(times[idx]),
                    temperature_c=hourly_at("temperature_2m", idx),
                    relative_humidity_pct=hourly_at("relative_humidity_2m", idx),
                    dew_point_c=hourly_at("dew_point_2m", idx),
                    visibility_meters=hourly_at("visibility", idx),
                    wind_speed_kmh=hourly_at("wind_speed_10m", idx),
                    wind_direction_deg=hourly_at("wind_direction_10m", idx),
                    wind_gusts_kmh=hourly_at("wind_gusts_10m", idx),
                    precipitation_mm=hourly_at("precipitation", idx),
                    cloud_cover_pct=hourly_at("cloud_cover", idx),
                    pressure_hpa=hourly_at("surface_pressure", idx),
                    weather_code=h_code,
                    condition_label=decode_wmo_code(h_code),
                )
            )

        now_utc = datetime.now(timezone.utc)
        expires_utc = now_utc + timedelta(seconds=settings.weather_cache_ttl_seconds)

        resolved_location = location.model_copy(
            update={"timezone": raw.get("timezone") or location.timezone}
        )

        return WeatherDataModel(
            location=resolved_location,
            observed_at=str(current_time or now_utc.isoformat()),
            fetched_at=now_utc.isoformat(),
            source="Open-Meteo",
            data_status="current",
            is_stale=False,
            stale_reason=None,
            cache_expires_at=expires_utc.isoformat(),
            temperature_c=temp_c,
            relative_humidity_pct=humidity_pct,
            dew_point_c=dew_point_c,
            dew_point_spread_c=dew_spread_c,
            visibility_meters=visibility_meters,
            wind_speed_kmh=wind_speed_kmh,
            wind_direction_deg=wind_dir_deg,
            wind_direction_cardinal=degrees_to_cardinal(wind_dir_deg),
            wind_gusts_kmh=wind_gusts_kmh,
            precipitation_mm=precipitation_mm,
            cloud_cover_pct=cloud_cover_pct,
            pressure_hpa=pressure_hpa,
            weather_code=weather_code,
            condition_label=decode_wmo_code(weather_code),
            is_day=is_day,
            missing_parameters=missing_parameters,
            hourly_trend=hourly_trend,
        )


weather_service = OpenMeteoWeatherService()
