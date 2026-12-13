"""Server-sent queue display snapshots."""

import asyncio
import json
import time
from collections.abc import AsyncIterator
from weakref import WeakKeyDictionary

from fastapi import APIRouter, Request
from fastapi.responses import StreamingResponse

from app.database import SessionLocal
from app.services.queue_service import QueueService

router = APIRouter(prefix="/api", tags=["live updates"])

_REFRESH_SECONDS = 1.0
_loop_locks: WeakKeyDictionary[asyncio.AbstractEventLoop, asyncio.Lock] = WeakKeyDictionary()
_cached_payload: str | None = None
_cached_at: float = 0.0
_cached_factory: object | None = None


def _fetch_snapshot_payload() -> str:
    """Run the synchronous snapshot query outside the event loop."""
    with SessionLocal() as session:
        return json.dumps(QueueService(session).stream_snapshot())


async def _get_shared_snapshot() -> str:
    """Share one snapshot per second across all connected SSE clients."""
    global _cached_payload, _cached_at, _cached_factory
    loop = asyncio.get_running_loop()
    lock = _loop_locks.get(loop)
    if lock is None:
        lock = asyncio.Lock()
        _loop_locks[loop] = lock
    async with lock:
        now = time.monotonic()
        if (
            _cached_payload is None
            or _cached_factory is not SessionLocal
            or (now - _cached_at) >= _REFRESH_SECONDS
        ):
            _cached_payload = await asyncio.to_thread(_fetch_snapshot_payload)
            _cached_at = time.monotonic()
            _cached_factory = SessionLocal
        return _cached_payload


@router.get("/stream")
async def stream(request: Request) -> StreamingResponse:
    """Emit a privacy-safe public snapshot only when queue display data changes."""

    async def generate() -> AsyncIterator[str]:
        last_payload: str | None = None
        while not await request.is_disconnected():
            payload = await _get_shared_snapshot()
            if payload != last_payload:
                yield f"data: {payload}\n\n"
                last_payload = payload
            await asyncio.sleep(1)

    return StreamingResponse(
        generate(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )
