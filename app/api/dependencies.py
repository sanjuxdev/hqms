"""FastAPI dependencies for service construction."""

from collections.abc import Generator
from typing import Annotated

from fastapi import Depends
from sqlalchemy.orm import Session

from app.database import get_db
from app.services.analytics_service import AnalyticsService
from app.services.queue_service import QueueService


def get_service(
    db: Annotated[Session, Depends(get_db)],
) -> Generator[QueueService, None, None]:
    """Construct a queue service with injectable session and default clock."""
    yield QueueService(db)


def get_analytics_service(
    db: Annotated[Session, Depends(get_db)],
) -> Generator[AnalyticsService, None, None]:
    """Construct an analytics service bound to the request-scoped database session."""
    yield AnalyticsService(db)
