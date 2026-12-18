"""Environment-based configuration and logging setup for FogGuard AI FastAPI backend.

No API keys or secrets are required for Phase 2:
- Open-Meteo is a free public weather/geocoding API (no key required).
- All configuration variables below have safe local-development defaults.
"""

from __future__ import annotations

import logging
import os
from dataclasses import dataclass
from typing import List

from dotenv import load_dotenv

load_dotenv()


def _env_str(name: str, default: str, *aliases: str) -> str:
    for key in (name, *aliases):
        val = os.getenv(key)
        if val is not None and val.strip() != "":
            return val.strip()
    return default


def _env_int(name: str, default: int, *aliases: str) -> int:
    for key in (name, *aliases):
        val = os.getenv(key)
        if val is not None and val.strip() != "":
            try:
                return int(val.strip())
            except ValueError:
                pass
    return default


def _env_float(name: str, default: float, *aliases: str) -> float:
    for key in (name, *aliases):
        val = os.getenv(key)
        if val is not None and val.strip() != "":
            try:
                return float(val.strip())
            except ValueError:
                pass
    return default


@dataclass(frozen=True)
class Settings:
    app_name: str = "FogGuard AI Weather & Risk API"
    app_version: str = "2.0.0"
    environment: str = _env_str("ENVIRONMENT", "development", "NODE_ENV")
    backend_host: str = _env_str("BACKEND_HOST", "127.0.0.1")
    backend_port: int = _env_int("BACKEND_PORT", 8000, "FASTAPI_PORT")
    frontend_origin: str = _env_str("FRONTEND_ORIGIN", "http://localhost:3000")
    cors_allowed_origins_raw: str = _env_str(
        "CORS_ALLOWED_ORIGINS",
        "http://localhost:3000,http://127.0.0.1:3000,http://localhost:5173,http://127.0.0.1:5173",
    )
    app_url: str = _env_str("APP_URL", "")
    open_meteo_timeout_seconds: float = _env_float(
        "OPEN_METEO_TIMEOUT", 8.0, "OPEN_METEO_TIMEOUT_SECONDS"
    )
    open_meteo_max_retries: int = _env_int("OPEN_METEO_MAX_RETRIES", 2)
    weather_cache_ttl_seconds: int = _env_int(
        "WEATHER_CACHE_TTL", 600, "WEATHER_CACHE_TTL_SECONDS"
    )
    rate_limit_window_seconds: int = _env_int(
        "RATE_LIMIT_WINDOW", 60, "RATE_LIMIT_WINDOW_SECONDS"
    )
    rate_limit_max_requests: int = _env_int("RATE_LIMIT_MAX_REQUESTS", 120)
    log_level: str = _env_str("LOG_LEVEL", "INFO").upper()

    @property
    def allowed_origins(self) -> List[str]:
        origins = [
            o.strip()
            for o in self.cors_allowed_origins_raw.split(",")
            if o.strip()
        ]
        if self.frontend_origin and self.frontend_origin not in origins:
            origins.append(self.frontend_origin)
        if (
            self.app_url
            and self.app_url.startswith(("http://", "https://"))
            and "MY_APP_URL" not in self.app_url
            and self.app_url not in origins
        ):
            origins.append(self.app_url.rstrip("/"))
        return origins


settings = Settings()

logging.basicConfig(
    level=getattr(logging, settings.log_level, logging.INFO),
    format="%(asctime)s | %(levelname)s | %(name)s | %(message)s",
)
logger = logging.getLogger("fogguard")
