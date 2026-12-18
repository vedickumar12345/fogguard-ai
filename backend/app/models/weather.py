"""Pydantic models for Open-Meteo geocoding and normalized weather intelligence."""

from __future__ import annotations

from typing import List, Literal, Optional
from pydantic import BaseModel, Field


class GeoLocationModel(BaseModel):
    name: str = Field(..., description="City or locality name")
    admin1: Optional[str] = Field(None, description="State or province")
    country: Optional[str] = Field(None, description="Country name")
    latitude: float = Field(..., ge=-90, le=90)
    longitude: float = Field(..., ge=-180, le=180)
    timezone: Optional[str] = None
    display_name: str = Field(..., description="Formatted display name")


class HourlyWeatherPointModel(BaseModel):
    time: str
    temperature_c: Optional[float] = None
    relative_humidity_pct: Optional[float] = None
    dew_point_c: Optional[float] = None
    visibility_meters: Optional[float] = None
    wind_speed_kmh: Optional[float] = None
    wind_direction_deg: Optional[float] = None
    wind_gusts_kmh: Optional[float] = None
    precipitation_mm: Optional[float] = None
    cloud_cover_pct: Optional[float] = None
    pressure_hpa: Optional[float] = None
    weather_code: Optional[int] = None
    condition_label: str = "Unavailable"


class WeatherDataModel(BaseModel):
    location: GeoLocationModel
    observed_at: str = Field(..., description="Timestamp of the meteorological observation")
    fetched_at: str = Field(..., description="UTC ISO timestamp when FogGuard retrieved or served the payload")
    source: Literal["Open-Meteo"] = "Open-Meteo"
    data_status: Literal["current", "cached"] = Field(
        ..., description="Indicates whether data was fetched live in this request or served from cache"
    )
    is_stale: bool = Field(
        False, description="True only when live refresh failed and an expired cached observation was returned"
    )
    stale_reason: Optional[str] = None
    cache_expires_at: Optional[str] = None

    temperature_c: Optional[float] = Field(None, description="2m air temperature in °C")
    relative_humidity_pct: Optional[float] = Field(None, description="2m relative humidity in %")
    dew_point_c: Optional[float] = Field(None, description="2m dew point temperature in °C")
    dew_point_spread_c: Optional[float] = Field(
        None, description="Temperature minus dew point (T - Td) in °C"
    )
    visibility_meters: Optional[float] = Field(None, description="Surface horizontal visibility in meters")
    wind_speed_kmh: Optional[float] = Field(None, description="10m wind speed in km/h")
    wind_direction_deg: Optional[float] = Field(None, description="10m wind direction in degrees (0-360)")
    wind_direction_cardinal: Optional[str] = Field(None, description="Compass direction label (e.g. NNE)")
    wind_gusts_kmh: Optional[float] = Field(None, description="10m wind gusts in km/h")
    precipitation_mm: Optional[float] = Field(None, description="Current precipitation in mm")
    cloud_cover_pct: Optional[float] = Field(None, description="Total cloud cover in %")
    pressure_hpa: Optional[float] = Field(None, description="Atmospheric pressure (surface or MSL) in hPa")
    weather_code: Optional[int] = Field(None, description="WMO weather interpretation code")
    condition_label: str = Field("Unavailable", description="Human-readable WMO weather condition")
    is_day: Optional[bool] = None

    missing_parameters: List[str] = Field(default_factory=list)
    hourly_trend: List[HourlyWeatherPointModel] = Field(default_factory=list)


class GeocodeSearchResponse(BaseModel):
    query: str
    results: List[GeoLocationModel]
