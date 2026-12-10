"""FastAPI application entry point."""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI

from app.database import init_db


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    """Initialize persistent tables before serving requests."""
    init_db()
    yield


app = FastAPI(title="Hospital Queue Management System", lifespan=lifespan)


@app.get("/api/health")
def health() -> dict[str, str]:
    """Report liveness of the HQMS API."""
    return {"status": "ok"}
