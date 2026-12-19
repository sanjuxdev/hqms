"""Analytics, append-only event inspection, and CSV export endpoints."""

import csv
import io
from datetime import date
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Query, Response
from fastapi.responses import StreamingResponse

from app.api.dependencies import (
    AnalyticsUser,
    get_analytics_service,
    get_service,
)
from app.schemas import EventOut, EventPageOut, HourlyStatOut
from app.services.analytics_service import AnalyticsService
from app.services.queue_service import QueueService

router = APIRouter(prefix="/api", tags=["analytics"])


def _event_dict(event: Any) -> dict[str, Any]:
    """Transport-safe append-only queue event values."""
    return {
        "id": event.id,
        "entry_id": event.entry_id,
        "event_type": event.event_type,
        "from_status": event.from_status,
        "to_status": event.to_status,
        "doctor_id": event.doctor_id,
        "detail": getattr(event, "detail", None),
        "occurred_at": event.occurred_at,
    }


@router.get("/stats/summary")
def stats_summary(
    service: Annotated[AnalyticsService, Depends(get_analytics_service)],
    _user: AnalyticsUser,
    start_date: Annotated[date | None, Query()] = None,
    end_date: Annotated[date | None, Query()] = None,
) -> dict[str, Any]:
    """Return current wait, service, throughput, and no-show metrics."""
    return service.summary(start_date=start_date, end_date=end_date)


@router.get("/stats/hourly", response_model=list[HourlyStatOut])
def stats_hourly(
    service: Annotated[AnalyticsService, Depends(get_analytics_service)],
    _user: AnalyticsUser,
    start_date: Annotated[date | None, Query()] = None,
    end_date: Annotated[date | None, Query()] = None,
) -> list[dict[str, Any]]:
    """Return hourly arrival and completion counts."""
    return service.hourly(start_date=start_date, end_date=end_date)


def _csv_response(start: date, end: date, rows: list[Any]) -> StreamingResponse:
    """Build a privacy-safe queue-history CSV with an attachment filename."""
    buffer = io.StringIO()
    writer = csv.writer(buffer)
    writer.writerow(
        [
            "ticket_code",
            "triage_level",
            "status",
            "doctor_id",
            "arrived_at",
            "called_at",
            "started_at",
            "completed_at",
            "simulation",
        ]
    )
    for row in rows:
        writer.writerow(
            [
                row.ticket_code,
                row.triage_level,
                row.status,
                row.doctor_id if row.doctor_id is not None else "",
                row.arrived_at.isoformat() if row.arrived_at else "",
                row.called_at.isoformat() if row.called_at else "",
                row.started_at.isoformat() if row.started_at else "",
                row.completed_at.isoformat() if row.completed_at else "",
                "true" if getattr(row, "is_simulation", False) else "false",
            ]
        )
    filename = f"hqms-queue-{start.isoformat()}_to_{end.isoformat()}.csv"
    return StreamingResponse(
        iter([buffer.getvalue()]),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get("/stats/export.csv")
def export_queue_csv(
    service: Annotated[AnalyticsService, Depends(get_analytics_service)],
    _user: AnalyticsUser,
    start_date: Annotated[date | None, Query()] = None,
    end_date: Annotated[date | None, Query()] = None,
) -> StreamingResponse:
    """Export privacy-safe queue history for a date range as CSV."""
    start, end, rows = service.entries_for_export(start_date=start_date, end_date=end_date)
    return _csv_response(start, end, rows)


@router.get("/events", response_model=list[EventOut])
def recent_events(
    service: Annotated[QueueService, Depends(get_service)],
    _user: AnalyticsUser,
    response: Response,
    event_type: Annotated[str | None, Query(max_length=16)] = None,
    entry_id: Annotated[int | None, Query(ge=1)] = None,
    simulation_only: Annotated[bool, Query()] = False,
    from_date: Annotated[date | None, Query(alias="from")] = None,
    to_date: Annotated[date | None, Query(alias="to")] = None,
    limit: Annotated[int, Query(ge=0, le=1000)] = 100,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> list[dict[str, Any]]:
    """Return filtered immutable queue events, newest first, with X-Total-Count."""
    rows, total = service.event_page(
        event_type=event_type,
        entry_id=entry_id,
        simulation_only=simulation_only,
        start_date=from_date,
        end_date=to_date,
        limit=limit,
        offset=offset,
    )
    response.headers["X-Total-Count"] = str(total)
    return [_event_dict(event) for event in rows]


@router.get("/audit/queue-events", response_model=EventPageOut)
def queue_event_page(
    service: Annotated[QueueService, Depends(get_service)],
    _user: AnalyticsUser,
    event_type: Annotated[str | None, Query(max_length=16)] = None,
    entry_id: Annotated[int | None, Query(ge=1)] = None,
    simulation_only: Annotated[bool, Query()] = False,
    from_date: Annotated[date | None, Query(alias="from")] = None,
    to_date: Annotated[date | None, Query(alias="to")] = None,
    limit: Annotated[int, Query(ge=1, le=500)] = 100,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> EventPageOut:
    """Return a paginated append-only queue-event audit envelope."""
    rows, total = service.event_page(
        event_type=event_type,
        entry_id=entry_id,
        simulation_only=simulation_only,
        start_date=from_date,
        end_date=to_date,
        limit=limit,
        offset=offset,
    )
    return EventPageOut(
        items=[EventOut(**_event_dict(event)) for event in rows],
        total=total,
        limit=limit,
        offset=offset,
    )
