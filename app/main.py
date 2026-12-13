"""FastAPI application entry point."""

import asyncio
import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from app.api import doctors, patients, queue, stats, stream, synthetic
from app.database import SessionLocal, init_db
from app.errors import QueueError
from app.models import Doctor
from app.services.queue_service import QueueService

logger = logging.getLogger(__name__)


async def _expire_called_entries() -> None:
    """Check stale called entries every 30 seconds using fresh sessions."""
    while True:
        await asyncio.sleep(30)
        try:
            with SessionLocal() as session:
                QueueService(session).expire_called()
        except Exception:
            logger.exception("Background no-show expiry failed")


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    """Initialize persistent tables and run the no-show expiry worker."""
    init_db()
    with SessionLocal() as session:
        if session.query(Doctor).count() == 0:
            session.add_all([Doctor(name="Doctor 1"), Doctor(name="Doctor 2")])
            session.commit()
    expiry_task = asyncio.create_task(_expire_called_entries())
    try:
        yield
    finally:
        expiry_task.cancel()
        try:
            await expiry_task
        except asyncio.CancelledError:
            pass


app = FastAPI(title="Hospital Queue Management System", lifespan=lifespan)

app.include_router(patients.router)
app.include_router(queue.router)
app.include_router(doctors.router)
app.include_router(stats.router)
app.include_router(stream.router)
app.include_router(synthetic.router)


@app.exception_handler(QueueError)
async def queue_error_handler(_request: Request, exc: QueueError) -> JSONResponse:
    """Log and map expected queue-domain failures to stable API responses."""
    logger.warning("Queue request rejected: %s", exc)
    status = {
        "NOT_FOUND": 404,
        "QUEUE_EMPTY": 404,
        "INVALID_TRANSITION": 409,
        "DOCTOR_BUSY": 409,
    }.get(exc.code, 400)
    return JSONResponse(
        status_code=status,
        content={"error": {"code": exc.code, "message": str(exc)}},
    )


@app.exception_handler(HTTPException)
async def http_error_handler(_request: Request, exc: HTTPException) -> JSONResponse:
    """Log explicit HTTP errors while preserving FastAPI's status and detail."""
    logger.warning("HTTP request rejected (%s): %s", exc.status_code, exc.detail)
    return JSONResponse(status_code=exc.status_code, content={"detail": exc.detail})


@app.exception_handler(RequestValidationError)
async def validation_error_handler(
    _request: Request, exc: RequestValidationError
) -> JSONResponse:
    """Log malformed requests and return the documented validation envelope."""
    logger.warning("Request validation failed: %s", exc)
    return JSONResponse(
        status_code=422,
        content={
            "error": {
                "code": "VALIDATION_ERROR",
                "message": "Request validation failed",
                "details": exc.errors(),
            }
        },
    )


@app.get("/api/health")
def health() -> dict[str, str]:
    """Report liveness of the HQMS API."""
    return {"status": "ok"}


static_dir = Path(__file__).resolve().parent / "static"
if static_dir.exists():
    app.mount("/static", StaticFiles(directory=static_dir), name="static")

    @app.get("/kiosk.html", include_in_schema=False)
    def kiosk_page() -> FileResponse:
        """Serve the reception kiosk page."""
        return FileResponse(static_dir / "kiosk.html")

    @app.get("/console.html", include_in_schema=False)
    def console_page() -> FileResponse:
        """Serve the doctor console page."""
        return FileResponse(static_dir / "console.html")

    @app.get("/display.html", include_in_schema=False)
    def display_page() -> FileResponse:
        """Serve the public waiting-room display."""
        return FileResponse(static_dir / "display.html")

    @app.get("/dashboard.html", include_in_schema=False)
    def dashboard_page() -> FileResponse:
        """Serve the administrative analytics dashboard."""
        return FileResponse(static_dir / "dashboard.html")
