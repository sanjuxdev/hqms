"""PostgreSQL-specific integration tests against HQMS_TEST_DB_URL."""

import os
from collections.abc import Generator
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from uuid import uuid4

import pytest
from alembic.config import Config
from dotenv import dotenv_values
from sqlalchemy import create_engine, select, text
from sqlalchemy.engine import Engine
from sqlalchemy.exc import DBAPIError
from sqlalchemy.orm import Session, sessionmaker

from alembic import command
from app.models import QueueEntry
from app.repositories import QueueRepository
from app.services.queue_service import QueueService

pytestmark = pytest.mark.postgres

_ENV_PATH = Path(__file__).resolve().parents[2] / ".env"


def _get_test_db_url() -> str | None:
    env_file = dotenv_values(_ENV_PATH) if _ENV_PATH.exists() else {}
    test_url = os.getenv("HQMS_TEST_DB_URL") or env_file.get("HQMS_TEST_DB_URL")
    if not test_url:
        return None
    prod_url = os.getenv("HQMS_DB_URL") or env_file.get("HQMS_DB_URL")
    if prod_url and test_url == prod_url:
        pytest.fail("Refusing to run postgres tests: HQMS_TEST_DB_URL equals HQMS_DB_URL")
    return test_url


@pytest.fixture(scope="module")
def pg_engine() -> Generator[Engine, None, None]:
    """Migrate HQMS_TEST_DB_URL and yield a pooled SQLAlchemy engine."""
    test_url = _get_test_db_url()
    if not test_url:
        pytest.skip("HQMS_TEST_DB_URL is not set")

    from app.config import settings

    alembic_cfg = Config(str(Path(__file__).resolve().parents[2] / "alembic.ini"))
    previous_url = settings.db_url
    settings.db_url = test_url
    try:
        command.upgrade(alembic_cfg, "head")
    finally:
        settings.db_url = previous_url

    engine = create_engine(test_url, pool_pre_ping=True, pool_size=10, max_overflow=10)
    try:
        yield engine
    finally:
        engine.dispose()


def test_postgres_30_parallel_registrations(pg_engine: Engine) -> None:
    """30 concurrent registrations must produce 30 unique tickets."""
    session_factory = sessionmaker(bind=pg_engine, autoflush=False, expire_on_commit=False)

    def register_one(_idx: int) -> str:
        with session_factory() as db:
            service = QueueService(db)
            entry = service.register(3)
            return entry.ticket_code

    with ThreadPoolExecutor(max_workers=10) as pool:
        tickets = list(pool.map(register_one, range(30)))

    assert len(tickets) == 30
    assert len(set(tickets)) == 30


def test_postgres_parallel_call_next_same_doctor(pg_engine: Engine) -> None:
    """Concurrent call_next for the same doctor must assign at most one active ticket."""
    session_factory = sessionmaker(bind=pg_engine, autoflush=False, expire_on_commit=False)
    tag = uuid4().hex[:8]

    with session_factory() as db:
        repo = QueueRepository(db)
        doctor = repo.add_doctor(f"Dr. PG {tag}")
        db.commit()
        doctor_id = doctor.id

        service = QueueService(db)
        service.register(2)
        service.register(2)

    def attempt_call(_idx: int) -> int | None:
        with session_factory() as db:
            service = QueueService(db)
            try:
                entry = service.call_next(doctor_id)
                return entry.id if entry is not None else None
            except Exception:
                return None

    with ThreadPoolExecutor(max_workers=8) as pool:
        results = list(pool.map(attempt_call, range(8)))

    assigned = [entry_id for entry_id in results if entry_id is not None]
    assert len(assigned) == 1

    with Session(pg_engine) as db:
        active = db.scalars(
            select(QueueEntry).where(
                QueueEntry.doctor_id == doctor_id,
                QueueEntry.status == "CALLED",
            )
        ).all()
        assert len(active) == 1
        assert active[0].id == assigned[0]


def test_postgres_queue_events_immutability_triggers(pg_engine: Engine) -> None:
    """UPDATE, DELETE, and TRUNCATE on queue_events must be rejected by triggers."""
    session_factory = sessionmaker(bind=pg_engine, autoflush=False, expire_on_commit=False)
    with session_factory() as db:
        service = QueueService(db)
        entry = service.register(3)
        entry_id = entry.id

    with pg_engine.begin() as conn:
        with pytest.raises(DBAPIError, match="append-only"):
            conn.execute(
                text("UPDATE queue_events SET event_type = 'TAMPERED' WHERE entry_id = :id"),
                {"id": entry_id},
            )

    with pg_engine.begin() as conn:
        with pytest.raises(DBAPIError, match="append-only"):
            conn.execute(
                text("DELETE FROM queue_events WHERE entry_id = :id"),
                {"id": entry_id},
            )

    with pg_engine.begin() as conn:
        with pytest.raises(DBAPIError, match="append-only"):
            conn.execute(text("TRUNCATE TABLE queue_events"))


@pytest.mark.postgres
def test_postgres_simulation_runs_rls_and_role_privileges(pg_engine: Engine) -> None:
    """simulation_runs must exist with RLS enabled and no anon/authenticated privileges."""
    with pg_engine.connect() as conn:
        row = conn.execute(
            text(
                """
                SELECT c.relrowsecurity
                FROM pg_class AS c
                JOIN pg_namespace AS n ON n.oid = c.relnamespace
                WHERE n.nspname = 'public'
                  AND c.relname = 'simulation_runs'
                  AND c.relkind = 'r'
                """
            )
        ).first()
        assert row is not None, "public.simulation_runs table does not exist"
        assert row.relrowsecurity is True

        policy_count = conn.execute(
            text(
                """
                SELECT COUNT(*)
                FROM pg_policies
                WHERE schemaname = 'public'
                  AND tablename = 'simulation_runs'
                """
            )
        ).scalar_one()
        assert policy_count == 0

        seq_name = conn.execute(
            text("SELECT pg_get_serial_sequence('public.simulation_runs', 'id')")
        ).scalar_one()
        assert seq_name is not None, "public.simulation_runs.id serial sequence does not exist"

        roles = (
            conn.execute(
                text("SELECT rolname FROM pg_roles WHERE rolname IN ('anon', 'authenticated')")
            )
            .scalars()
            .all()
        )
        for role_name in roles:
            for privilege in (
                "SELECT",
                "INSERT",
                "UPDATE",
                "DELETE",
                "TRUNCATE",
                "REFERENCES",
                "TRIGGER",
            ):
                has_priv = conn.execute(
                    text("SELECT has_table_privilege(:role, 'public.simulation_runs', :priv)"),
                    {"role": role_name, "priv": privilege},
                ).scalar_one()
                assert has_priv is False, f"Role {role_name} unexpectedly has {privilege}"

            for seq_privilege in ("USAGE", "SELECT", "UPDATE"):
                has_seq_priv = conn.execute(
                    text("SELECT has_sequence_privilege(:role, :seq, :priv)"),
                    {"role": role_name, "seq": seq_name, "priv": seq_privilege},
                ).scalar_one()
                assert has_seq_priv is False, (
                    f"Role {role_name} unexpectedly has sequence {seq_privilege}"
                )
