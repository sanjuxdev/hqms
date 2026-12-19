"""FastAPI application entry point."""

import asyncio
import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, HTTPException, Request
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse, Response
from fastapi.staticfiles import StaticFiles

from app.api import auth, doctors, patients, queue, sim, stats, stream, synthetic, users
from app.api import settings as settings_api
from app.api.dependencies import get_simulation_manager
from app.config import settings as app_settings
from app.database import SessionLocal, init_db
from app.errors import QueueError
from app.models import Doctor, User
from app.services.auth_service import hash_password
from app.services.queue_service import QueueService

logger = logging.getLogger(__name__)


async def _expire_called_entries() -> None:
    """Check stale called entries every 30 seconds using fresh sessions."""
    while True:
        await asyncio.sleep(30)
        try:
            with SessionLocal() as session:
                QueueService(session).expire_called(preserve_emergencies=True)
        except Exception:
            logger.exception("Background no-show expiry failed")


def _seed_demo_users(session) -> None:
    """Seed synthetic demo staff accounts only when HQMS_DEV=1."""
    from app.services.queue_service import utcnow

    now = utcnow()
    doctor = session.query(Doctor).order_by(Doctor.id).first()
    password_hash = hash_password(app_settings.demo_password)
    domain = app_settings.demo_emails
    session.add_all(
        [
            User(
                username="admin",
                email=f"admin@{domain}",
                password_hash=password_hash,
                role="ADMIN",
                created_at=now,
            ),
            User(
                username="reception",
                email=f"reception@{domain}",
                password_hash=password_hash,
                role="RECEPTIONIST",
                created_at=now,
            ),
            User(
                username="doctor1",
                email=f"doctor1@{domain}",
                password_hash=password_hash,
                role="DOCTOR",
                doctor_id=doctor.id if doctor else None,
                created_at=now,
            ),
            User(
                username="viewer",
                email=f"viewer@{domain}",
                password_hash=password_hash,
                role="VIEWER",
                created_at=now,
            ),
        ]
    )
    session.commit()


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    """Initialize persistent tables and run the no-show expiry worker."""
    init_db()
    with SessionLocal() as session:
        if session.query(Doctor).count() == 0:
            if app_settings.dev_enabled:
                from app.services.doctor_directory import ensure_hospital_doctors

                ensure_hospital_doctors(session, force=True)
            else:
                session.add_all([Doctor(name="Doctor 1"), Doctor(name="Doctor 2")])
            session.commit()
        else:
            from app.services.doctor_directory import ensure_hospital_doctors

            try:
                ensure_hospital_doctors(session, force=False)
            except Exception:
                session.rollback()
                logger.exception("Hospital suite sync failed on startup; continuing")
        if app_settings.dev_enabled and session.query(User).count() == 0:
            _seed_demo_users(session)
    expiry_task = asyncio.create_task(_expire_called_entries())
    try:
        yield
    finally:
        expiry_task.cancel()
        try:
            await expiry_task
        except asyncio.CancelledError:
            pass
        get_simulation_manager().close_all()


app = FastAPI(title="Hospital Queue Management System", lifespan=lifespan)

_CSP = (
    "default-src 'self'; "
    "script-src 'self' 'unsafe-inline'; "
    "style-src 'self' 'unsafe-inline'; "
    "img-src 'self' data: blob:; "
    "font-src 'self' data:; "
    "connect-src 'self' blob:; "
    "object-src 'none'; "
    "base-uri 'self'; "
    "form-action 'self'; "
    "frame-ancestors 'none'"
)


@app.middleware("http")
async def security_headers(request: Request, call_next):
    """Attach conservative browser-isolation headers to every response."""
    response = await call_next(request)
    response.headers.setdefault("Content-Security-Policy", _CSP)
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("X-Frame-Options", "DENY")
    response.headers.setdefault("Referrer-Policy", "same-origin")
    response.headers.setdefault(
        "Permissions-Policy",
        "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
    )
    return response


app.include_router(auth.router)
app.include_router(users.router)
app.include_router(settings_api.router)
app.include_router(patients.router)
app.include_router(queue.router)
app.include_router(doctors.router)
app.include_router(stats.router)
app.include_router(stream.router)
app.include_router(synthetic.router)
app.include_router(sim.router)


@app.exception_handler(QueueError)
async def queue_error_handler(_request: Request, exc: QueueError) -> JSONResponse:
    """Log and map expected queue-domain failures to stable API responses."""
    logger.warning("Queue request rejected: %s", exc)
    status = {
        "NOT_FOUND": 404,
        "QUEUE_EMPTY": 404,
        "INVALID_TRANSITION": 409,
        "DOCTOR_BUSY": 409,
        "SESSION_LIMIT_REACHED": 429,
        "UNAUTHENTICATED": 401,
        "INVALID_CREDENTIALS": 401,
        "FORBIDDEN": 403,
        "RATE_LIMITED": 429,
        "CONFLICT": 409,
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
async def validation_error_handler(_request: Request, exc: RequestValidationError) -> JSONResponse:
    """Log malformed requests and return the documented validation envelope."""
    logger.warning("Request validation failed: %s", exc)
    return JSONResponse(
        status_code=422,
        content={
            "error": {
                "code": "VALIDATION_ERROR",
                "message": "Request validation failed",
                "details": jsonable_encoder(exc.errors()),
            }
        },
    )


@app.get("/api/health")
def health() -> dict[str, str]:
    """Report liveness of the HQMS API."""
    return {"status": "ok"}


static_dir = Path(__file__).resolve().parent / "static"
frontend_dist = Path(__file__).resolve().parents[1] / "frontend" / "dist"

if static_dir.exists():
    app.mount("/static", StaticFiles(directory=static_dir), name="static")

    @app.get("/legacy-3d", include_in_schema=False)
    def legacy_3d_page() -> FileResponse:
        """Serve the original 3D mission-control page while it is ported to React."""
        return FileResponse(static_dir / "index.html")

if (frontend_dist / "assets").exists():
    app.mount(
        "/assets",
        StaticFiles(directory=frontend_dist / "assets"),
        name="frontend-assets",
    )


def _legacy_page(name: str) -> FileResponse:
    """Serve one of the dependency-free legacy HTML pages from app/static."""
    return FileResponse(static_dir / name)


@app.get("/kiosk.html", include_in_schema=False)
def kiosk_page() -> FileResponse:
    """Serve the reception kiosk page."""
    return _legacy_page("kiosk.html")


@app.get("/console.html", include_in_schema=False)
def console_page() -> FileResponse:
    """Serve the doctor console page."""
    return _legacy_page("console.html")


@app.get("/display.html", include_in_schema=False)
def display_page() -> FileResponse:
    """Serve the public waiting-room display."""
    return _legacy_page("display.html")


@app.get("/dashboard.html", include_in_schema=False)
def dashboard_page() -> FileResponse:
    """Serve the administrative analytics dashboard."""
    return _legacy_page("dashboard.html")


@app.get("/favicon.svg", include_in_schema=False)
def favicon() -> FileResponse:
    """Serve the SPA favicon, falling back to the legacy static copy."""
    candidate = frontend_dist / "favicon.svg"
    if candidate.exists():
        return FileResponse(candidate)
    return FileResponse(static_dir / "favicon.svg")


@app.get("/", include_in_schema=False)
def home_page() -> FileResponse:
    """Serve the built React SPA shell at the root."""
    index = frontend_dist / "index.html"
    if index.exists():
        return FileResponse(index)
    return FileResponse(static_dir / "index.html")


@app.get("/{full_path:path}", include_in_schema=False)
def spa_fallback(full_path: str) -> Response:
    """Serve the SPA shell for client-side routes without shadowing the API."""
    if full_path.startswith(("api/", "static/", "assets/")):
        return JSONResponse(status_code=404, content={"detail": "Not Found"})
    candidate = (frontend_dist / full_path).resolve()
    try:
        candidate.relative_to(frontend_dist.resolve())
    except ValueError:
        return JSONResponse(status_code=404, content={"detail": "Not Found"})
    if candidate.is_file():
        return FileResponse(candidate)
    index = frontend_dist / "index.html"
    if index.exists():
        return FileResponse(index)
    return JSONResponse(status_code=404, content={"detail": "Not Found"})
