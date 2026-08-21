"""Tiny in-memory sliding-window rate limiter.

Not a replacement for slowapi / redis-cluster; a targeted guardrail for
sensitive endpoints (/auth/login). State is per-worker in-process — good
enough for single-instance backends and safe under uvicorn's hot reload.
"""
from __future__ import annotations

import asyncio
import time
from collections import deque
from typing import Deque, Dict, Tuple

from fastapi import HTTPException, Request


class SlidingWindowLimiter:
    def __init__(self, *, max_hits: int, window_sec: float):
        self.max_hits = int(max_hits)
        self.window_sec = float(window_sec)
        self._buckets: Dict[str, Deque[float]] = {}
        self._lock = asyncio.Lock()

    def _client_key(self, request: Request) -> str:
        # X-Forwarded-For (first hop) then request.client.host
        xff = request.headers.get("x-forwarded-for") or ""
        if xff:
            return xff.split(",")[0].strip()
        return request.client.host if request.client else "unknown"

    async def check(self, request: Request) -> Tuple[bool, float]:
        now = time.monotonic()
        key = self._client_key(request)
        async with self._lock:
            q = self._buckets.setdefault(key, deque())
            # drop expired
            cutoff = now - self.window_sec
            while q and q[0] < cutoff:
                q.popleft()
            if len(q) >= self.max_hits:
                retry_after = self.window_sec - (now - q[0])
                return False, max(retry_after, 0.0)
            q.append(now)
            # opportunistic global cleanup (cheap, bounded)
            if len(self._buckets) > 2048:
                stale = [k for k, dq in self._buckets.items() if not dq]
                for k in stale[:512]:
                    self._buckets.pop(k, None)
            return True, 0.0

    async def enforce(self, request: Request) -> None:
        ok, retry_after = await self.check(request)
        if not ok:
            raise HTTPException(
                429,
                detail=f"too many attempts, retry in {int(retry_after) + 1}s",
                headers={"Retry-After": str(int(retry_after) + 1)},
            )


# Preconfigured limiter for auth login: 8 attempts per 60s per client.
LOGIN_LIMITER = SlidingWindowLimiter(max_hits=8, window_sec=60.0)
