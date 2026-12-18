"""Sliding-window per-IP rate limiter for public FastAPI endpoints."""

from __future__ import annotations

import math
import time
from collections import defaultdict
from typing import Dict, List

from fastapi import Request
from fastapi.responses import JSONResponse


class SlidingWindowRateLimiter:
    def __init__(self, window_seconds: int = 60, max_requests: int = 120) -> None:
        self.window_seconds = window_seconds
        self.max_requests = max_requests
        self._buckets: Dict[str, List[float]] = defaultdict(list)

    def reset(self) -> None:
        self._buckets.clear()

    def check(self, client_ip: str) -> tuple[bool, int]:
        now = time.monotonic()
        cutoff = now - self.window_seconds
        timestamps = [ts for ts in self._buckets[client_ip] if ts > cutoff]

        if len(timestamps) >= self.max_requests:
            retry_after = max(1, math.ceil(timestamps[0] + self.window_seconds - now))
            self._buckets[client_ip] = timestamps
            return False, retry_after

        timestamps.append(now)
        self._buckets[client_ip] = timestamps
        return True, 0


rate_limiter = SlidingWindowRateLimiter()


def extract_client_ip(request: Request) -> str:
    forwarded = request.headers.get("x-forwarded-for")
    if forwarded:
        return forwarded.split(",")[0].strip()
    if request.client and request.client.host:
        return request.client.host
    return "unknown"


def rate_limit_exceeded_response(retry_after: int) -> JSONResponse:
    return JSONResponse(
        status_code=429,
        headers={"Retry-After": str(retry_after)},
        content={
            "error": "RATE_LIMIT_EXCEEDED",
            "message": "Too many requests from this client. Please wait briefly and try again.",
            "retry_after_seconds": retry_after,
        },
    )
