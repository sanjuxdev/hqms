"""Analytics and append-only event inspection endpoints."""

from typing import Annotated, Any

from fastapi import APIRouter, Depends, Query

from app.api.dependencies import get_analytics_service, get_service
from app.schemas import EventOut, HourlyStatOut
from app.services.analytics_service import AnalyticsService
from app.services.queue_service import QueueService

router = APIRouter(prefix="/api", tags=["analytics"])


@router.get("/stats/summary")
def stats_summary(
    service: Annotated[AnalyticsService, Depends(get_analytics_service)],
) -> dict[str, Any]:
    """Return current wait, service, throughput, and no-show metrics."""
    return service.summary()


@router.get("/stats/hourly", response_model=list[HourlyStatOut])
def stats_hourly(
    service: Annotated[AnalyticsService, Depends(get_analytics_service)],
) -> list[dict[str, Any]]:
    """Return hourly arrival and completion counts."""
    return service.hourly()


@router.get("/events", response_model=list[EventOut])
def recent_events(
    service: Annotated[QueueService, Depends(get_service)],
    limit: int = Query(default=100, ge=0, le=1000),
) -> list[dict[str, Any]]:
    """Return recent immutable queue events, newest first."""
    return service.recent_events(limit)
