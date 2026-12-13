"""Server-sent queue display snapshots."""

import asyncio
import json
from collections.abc import AsyncIterator

from fastapi import APIRouter, Request
from fastapi.responses import StreamingResponse

from app.database import SessionLocal
from app.services.queue_service import QueueService

router = APIRouter(prefix="/api", tags=["live updates"])


@router.get("/stream")
async def stream(request: Request) -> StreamingResponse:
    """Emit a privacy-safe public snapshot only when queue display data changes."""

    async def generate() -> AsyncIterator[str]:
        last_payload: str | None = None
        while not await request.is_disconnected():
            with SessionLocal() as session:
                payload = json.dumps(QueueService(session).stream_snapshot())
            if payload != last_payload:
                yield f"data: {payload}\n\n"
                last_payload = payload
            await asyncio.sleep(1)

    return StreamingResponse(
        generate(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )
