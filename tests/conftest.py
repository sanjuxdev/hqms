"""Shared deterministic test fixtures."""

import os
from collections.abc import Generator
from datetime import datetime, timedelta

os.environ.setdefault("HQMS_DISABLE_DOTENV", "1")

import pytest
from sqlalchemy import create_engine, event
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

from app.database import Base
from app.repositories import QueueRepository
from app.services.queue_service import QueueService


class FakeClock:
    """Controllable naive-UTC clock for deterministic tests."""

    def __init__(self, start: datetime = datetime(2026, 1, 12, 9, 0, 0)) -> None:
        self.now = start

    def __call__(self) -> datetime:
        return self.now

    def advance(self, **kw: int) -> None:
        self.now += timedelta(**kw)


@pytest.fixture
def session() -> Generator[Session, None, None]:
    """Provide a fresh in-memory SQLite session with foreign keys enabled."""
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )

    @event.listens_for(engine, "connect")
    def enable_foreign_keys(connection: object, _record: object) -> None:
        cursor = connection.cursor()  # type: ignore[attr-defined]
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()

    Base.metadata.create_all(engine)
    factory = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)
    db = factory()
    try:
        yield db
    finally:
        db.close()
        Base.metadata.drop_all(engine)
        engine.dispose()


@pytest.fixture
def clock() -> FakeClock:
    """Provide a deterministic clock."""
    return FakeClock()


@pytest.fixture
def service(session: Session, clock: FakeClock) -> QueueService:
    """Provide a queue service backed by the isolated session."""
    return QueueService(session, clock=clock)


@pytest.fixture
def doctors(session: Session) -> list[object]:
    """Seed two synthetic doctor display labels."""
    repo = QueueRepository(session)
    created = [repo.add_doctor("Doctor 1"), repo.add_doctor("Doctor 2")]
    session.commit()
    return created
