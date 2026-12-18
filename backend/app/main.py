"""FogGuard AI FastAPI application entrypoint with CORS, rate limiting, and error handlers."""

from __future__ import annotations

from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.config import logger, settings
from app.routes import community, health, risk, weather
from app.services.rate_limiter import (
    SlidingWindowRateLimiter,
    extract_client_ip,
    rate_limit_exceeded_response,
)

app = FastAPI(
    title=settings.app_name,
    version=settings.app_version,
    description=(
        "FogGuard AI Phase 2 Backend: Live Open-Meteo weather intelligence, "
        "deterministic fog risk scoring (0-100), and rule-based winter road safety recommendations."
    ),
    docs_url="/docs",
    redoc_url="/redoc",
    openapi_url="/openapi.json",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.allowed_origins,
    allow_credentials=False,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Content-Type", "Accept"],
)

limiter = SlidingWindowRateLimiter(
    window_seconds=settings.rate_limit_window_seconds,
    max_requests=settings.rate_limit_max_requests,
)


@app.middleware("http")
async def rate_limit_and_log_middleware(request: Request, call_next):
    if request.url.path.startswith("/api/") and request.url.path != "/api/health":
        client_ip = extract_client_ip(request)
        allowed, retry_after = limiter.check(client_ip)
        if not allowed:
            logger.warning("Rate limit exceeded for IP %s on %s", client_ip, request.url.path)
            return rate_limit_exceeded_response(retry_after)

    response = await call_next(request)
    logger.info("%s %s -> %s", request.method, request.url.path, response.status_code)
    return response


@app.exception_handler(HTTPException)
async def http_exception_handler(_request: Request, exc: HTTPException):
    return JSONResponse(
        status_code=exc.status_code,
        content={
            "error": "HTTP_ERROR",
            "message": exc.detail if isinstance(exc.detail, str) else "Request error",
        },
    )


@app.exception_handler(RequestValidationError)
async def validation_exception_handler(_request: Request, exc: RequestValidationError):
    first = exc.errors()[0] if exc.errors() else {}
    field = ".".join(str(x) for x in first.get("loc", [])) or "input"
    msg = first.get("msg", "Invalid request input.")
    return JSONResponse(
        status_code=422,
        content={
            "error": "VALIDATION_ERROR",
            "message": f"Validation failed for {field}: {msg}",
        },
    )


@app.exception_handler(Exception)
async def unhandled_exception_handler(_request: Request, exc: Exception):
    logger.exception("Unhandled server exception: %s", exc)
    return JSONResponse(
        status_code=500,
        content={
            "error": "INTERNAL_SERVER_ERROR",
            "message": "An unexpected internal error occurred while processing the request.",
        },
    )


app.include_router(health.router)
app.include_router(weather.router)
app.include_router(risk.router)
app.include_router(community.router)
