"""Database access for queue data; event records are intentionally append-only."""

from datetime import date, datetime, time, timedelta
from typing import Any

from sqlalchemy import func, or_, select, update
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlalchemy.orm import Session

from app.enums import EventType, Status
from app.models import (
    AppSetting,
    AuthEvent,
    Doctor,
    Patient,
    QueueEntry,
    QueueEvent,
    SimulationRun,
    TicketCounter,
    User,
    UserSession,
)


class QueueRepository:
    """Encapsulate SQL queries used by queue services."""

    def __init__(self, session: Session) -> None:
        self.session = session

    def add_patient(self, triage: int, now: datetime) -> Patient:
        """Create an anonymised patient record."""
        patient = Patient(triage_level=int(triage), created_at=now)
        self.session.add(patient)
        self.session.flush()
        return patient

    def add_entry(
        self,
        patient_id: str,
        ticket_code: str,
        triage: int,
        now: datetime,
        patient_gender: str = "OTHER",
        is_simulation: bool = False,
        source: str | None = None,
    ) -> QueueEntry:
        """Create a WAITING queue entry with a synthetic avatar gender label."""
        entry = QueueEntry(
            patient_id=patient_id,
            ticket_code=ticket_code,
            triage_level=int(triage),
            patient_gender=patient_gender,
            is_simulation=bool(is_simulation),
            source=source[:64] if source else None,
            status=Status.WAITING.value,
            arrived_at=now,
        )
        self.session.add(entry)
        self.session.flush()
        return entry

    def get_entry(self, entry_id: int) -> QueueEntry | None:
        """Return one queue entry by identifier, if present."""
        return self.session.get(QueueEntry, entry_id)

    def get_most_recent_predecessor(
        self, entry_id: int, arrived_at: datetime
    ) -> QueueEntry | None:
        """Return the most recently entered queue entry before this arrival."""
        statement = (
            select(QueueEntry)
            .where(
                QueueEntry.id != entry_id,
                QueueEntry.arrived_at <= arrived_at,
            )
            .order_by(QueueEntry.arrived_at.desc(), QueueEntry.id.desc())
            .limit(1)
        )
        return self.session.scalars(statement).first()

    def list_waiting(self) -> list[QueueEntry]:
        """Return entries still waiting; priority ordering belongs to domain logic."""
        statement = select(QueueEntry).where(QueueEntry.status == Status.WAITING.value)
        return list(self.session.scalars(statement).all())

    def list_entries(
        self,
        start_date: date | None = None,
        end_date: date | None = None,
    ) -> list[QueueEntry]:
        """Return queue entries for administrative analytics calculations."""
        statement = select(QueueEntry)
        if start_date is not None:
            statement = statement.where(
                QueueEntry.arrived_at >= datetime.combine(start_date, time.min)
            )
        if end_date is not None:
            statement = statement.where(
                QueueEntry.arrived_at < datetime.combine(end_date + timedelta(days=1), time.min)
            )
        return list(self.session.scalars(statement).all())

    def list_expired_called(
        self, cutoff: datetime, *, preserve_emergencies: bool = False
    ) -> list[QueueEntry]:
        """Return called tickets older than the strict no-show grace cutoff."""
        statement = select(QueueEntry).where(
            QueueEntry.status == Status.CALLED.value,
            QueueEntry.called_at < cutoff,
        )
        if preserve_emergencies:
            statement = statement.where(QueueEntry.triage_level != 1)
        return list(self.session.scalars(statement).all())

    def count_prefix_today(self, prefix: str, day: date) -> int:
        """Count ticket codes for one triage prefix and naive-UTC calendar day."""
        start = datetime.combine(day, time.min)
        end = start + timedelta(days=1)
        statement = select(QueueEntry.id).where(
            QueueEntry.ticket_code.like(f"{prefix}-%"),
            QueueEntry.arrived_at >= start,
            QueueEntry.arrived_at < end,
        )
        return len(self.session.scalars(statement).all())

    def next_ticket_number(self, prefix: str, day: date) -> int:
        """Atomically increment and return the daily ticket sequence for a prefix."""
        dialect = self.session.get_bind().dialect.name
        insert_fn = pg_insert if dialect == "postgresql" else sqlite_insert
        stmt = (
            insert_fn(TicketCounter)
            .values(prefix=prefix, day=day, last_value=1)
            .on_conflict_do_update(
                index_elements=["prefix", "day"],
                set_={"last_value": TicketCounter.last_value + 1},
            )
            .returning(TicketCounter.last_value)
        )
        return int(self.session.execute(stmt).scalar_one())

    def add_event(
        self,
        entry_id: int,
        event_type: EventType | str,
        from_status: Status | str | None,
        to_status: Status | str,
        doctor_id: int | None,
        now: datetime,
        detail: str | None = None,
    ) -> QueueEvent:
        """Append a timestamped lifecycle event; no mutation methods are exposed."""
        event = QueueEvent(
            entry_id=entry_id,
            event_type=event_type.value if isinstance(event_type, EventType) else event_type,
            from_status=(from_status.value if isinstance(from_status, Status) else from_status),
            to_status=to_status.value if isinstance(to_status, Status) else to_status,
            doctor_id=doctor_id,
            detail=detail,
            occurred_at=now,
        )
        self.session.add(event)
        self.session.flush()
        return event

    def list_events(self, limit: int = 100) -> list[QueueEvent]:
        """List the newest audit events, bounded to a non-negative limit."""
        statement = select(QueueEvent).order_by(QueueEvent.id.desc()).limit(max(0, limit))
        return list(self.session.scalars(statement).all())


    def list_entry_page(
        self,
        *,
        status: str | None = None,
        triage_level: int | None = None,
        doctor_id: int | None = None,
        search: str | None = None,
        is_simulation: bool | None = None,
        start_date: date | None = None,
        end_date: date | None = None,
        limit: int = 50,
        offset: int = 0,
    ) -> tuple[list[QueueEntry], int]:
        """Return a filtered page of queue history plus the total count."""
        filters = []
        if status is not None:
            filters.append(QueueEntry.status == status)
        if triage_level is not None:
            filters.append(QueueEntry.triage_level == triage_level)
        if doctor_id is not None:
            filters.append(QueueEntry.doctor_id == doctor_id)
        if is_simulation is not None:
            filters.append(QueueEntry.is_simulation == bool(is_simulation))
        if search:
            filters.append(QueueEntry.ticket_code.ilike(f"%{search}%"))
        if start_date is not None:
            filters.append(QueueEntry.arrived_at >= datetime.combine(start_date, time.min))
        if end_date is not None:
            filters.append(
                QueueEntry.arrived_at
                < datetime.combine(end_date + timedelta(days=1), time.min)
            )
        count_statement = select(func.count()).select_from(QueueEntry).where(*filters)
        total = int(self.session.execute(count_statement).scalar_one())
        statement = (
            select(QueueEntry)
            .where(*filters)
            .order_by(QueueEntry.arrived_at.desc(), QueueEntry.id.desc())
            .limit(max(0, limit))
            .offset(max(0, offset))
        )
        return list(self.session.scalars(statement).all()), total

    def list_events_for_entry(self, entry_id: int) -> list[QueueEvent]:
        """Return one entry's append-only event timeline in chronological order."""
        statement = (
            select(QueueEvent)
            .where(QueueEvent.entry_id == entry_id)
            .order_by(QueueEvent.id)
        )
        return list(self.session.scalars(statement).all())

    def list_event_page(
        self,
        *,
        event_type: str | None = None,
        entry_id: int | None = None,
        simulation_only: bool = False,
        start_date: date | None = None,
        end_date: date | None = None,
        limit: int = 100,
        offset: int = 0,
    ) -> tuple[list[QueueEvent], int]:
        """Return a filtered page of append-only queue events plus the total."""
        filters = []
        if event_type is not None:
            filters.append(QueueEvent.event_type == event_type)
        if entry_id is not None:
            filters.append(QueueEvent.entry_id == entry_id)
        if simulation_only:
            filters.append(QueueEvent.detail.like("sim:%"))
        if start_date is not None:
            filters.append(QueueEvent.occurred_at >= datetime.combine(start_date, time.min))
        if end_date is not None:
            filters.append(
                QueueEvent.occurred_at
                < datetime.combine(end_date + timedelta(days=1), time.min)
            )
        count_statement = select(func.count()).select_from(QueueEvent).where(*filters)
        total = int(self.session.execute(count_statement).scalar_one())
        statement = (
            select(QueueEvent)
            .where(*filters)
            .order_by(QueueEvent.id.desc())
            .limit(max(0, limit))
            .offset(max(0, offset))
        )
        return list(self.session.scalars(statement).all()), total

    def add_doctor(self, name: str) -> Doctor:
        """Create a doctor record."""
        doctor = Doctor(name=name, is_active=True)
        self.session.add(doctor)
        self.session.flush()
        return doctor

    def get_doctor(self, doctor_id: int) -> Doctor | None:
        """Return one doctor by identifier, if present."""
        return self.session.get(Doctor, doctor_id)

    def list_doctors(self) -> list[Doctor]:
        """List all configured doctors in identifier order."""
        statement = select(Doctor).order_by(Doctor.id)
        return list(self.session.scalars(statement).all())

    def doctor_active_entry(self, doctor_id: int) -> QueueEntry | None:
        """Return a doctor's CALLED or IN_SERVICE entry, if any."""
        statement = select(QueueEntry).where(
            QueueEntry.doctor_id == doctor_id,
            QueueEntry.status.in_([Status.CALLED.value, Status.IN_SERVICE.value]),
        )
        return self.session.scalars(statement).first()

    def list_active_entries(self) -> list[QueueEntry]:
        """Return entries currently called or receiving service."""
        statement = select(QueueEntry).where(
            QueueEntry.status.in_([Status.CALLED.value, Status.IN_SERVICE.value])
        )
        return list(self.session.scalars(statement).all())

    def claim(self, entry_id: int, doctor_id: int, now: datetime) -> bool:
        """Atomically claim a waiting ticket only if the doctor remains free."""
        active_doctor_entry = (
            select(QueueEntry.id)
            .where(
                QueueEntry.doctor_id == doctor_id,
                QueueEntry.status.in_([Status.CALLED.value, Status.IN_SERVICE.value]),
            )
            .exists()
        )
        result = self.session.execute(
            update(QueueEntry)
            .where(
                QueueEntry.id == entry_id,
                QueueEntry.status == Status.WAITING.value,
                ~active_doctor_entry,
            )
            .values(
                status=Status.CALLED.value,
                doctor_id=doctor_id,
                called_at=now,
            )
            .execution_options(synchronize_session="fetch")
        )
        return result.rowcount == 1

    def set_status(self, entry: QueueEntry, new: Status, now: datetime) -> None:
        """Set a valid new state and its corresponding lifecycle timestamp."""
        entry.status = new.value
        if new is Status.IN_SERVICE:
            entry.started_at = now
        elif new is Status.COMPLETED:
            entry.completed_at = now

    def release_called(self, entry: QueueEntry, now: datetime) -> None:
        """Return a CALLED or overridden entry to WAITING so an emergency can take its room."""
        entry.status = Status.WAITING.value
        entry.doctor_id = None
        entry.called_at = None
        entry.started_at = None
        entry.completed_at = None
        self.session.flush()

    def set_doctor_active(self, doctor_id: int, is_active: bool) -> Doctor | None:
        """Update a doctor's active duty status and return the record if present."""
        doctor = self.get_doctor(doctor_id)
        if doctor is None:
            return None
        doctor.is_active = is_active
        self.session.flush()
        return doctor

    def add_simulation_run(
        self,
        *,
        scenario: str,
        seed: int,
        simulated_minutes: int,
        final_virtual_time: datetime,
        metrics: dict[str, Any],
        created_at: datetime,
    ) -> SimulationRun:
        """Persist an aggregate simulation run summary."""
        run = SimulationRun(
            scenario=scenario,
            seed=seed,
            simulated_minutes=simulated_minutes,
            final_virtual_time=final_virtual_time,
            metrics=metrics,
            created_at=created_at,
        )
        self.session.add(run)
        self.session.flush()
        return run

    def list_simulation_runs(
        self,
        *,
        scenario: str | None = None,
        limit: int = 50,
    ) -> list[SimulationRun]:
        """List saved simulation run summaries ordered newest first."""
        statement = select(SimulationRun)
        if scenario is not None:
            statement = statement.where(SimulationRun.scenario == scenario)
        statement = statement.order_by(SimulationRun.id.desc()).limit(max(0, limit))
        return list(self.session.scalars(statement).all())


class UserRepository:
    """Database access for staff accounts and role metadata."""

    def __init__(self, session: Session) -> None:
        self.session = session

    def add(
        self,
        *,
        username: str,
        role: str,
        now: datetime,
        email: str | None = None,
        password_hash: str | None = None,
        auth_subject: str | None = None,
        doctor_id: int | None = None,
        is_active: bool = True,
    ) -> User:
        """Insert a staff account and flush its generated identifier."""
        user = User(
            username=username,
            email=email,
            password_hash=password_hash,
            auth_subject=auth_subject,
            role=role,
            doctor_id=doctor_id,
            is_active=is_active,
            created_at=now,
        )
        self.session.add(user)
        self.session.flush()
        return user

    def get(self, user_id: str) -> User | None:
        """Return a staff account by identifier."""
        return self.session.get(User, user_id)

    def get_by_username(self, username: str) -> User | None:
        """Return a staff account by login handle, case-insensitively."""
        statement = select(User).where(func.lower(User.username) == username.casefold())
        return self.session.scalars(statement).first()

    def get_by_email(self, email: str) -> User | None:
        """Return a staff account by email, case-insensitively."""
        statement = select(User).where(func.lower(User.email) == email.casefold())
        return self.session.scalars(statement).first()

    def get_by_auth_subject(self, subject: str) -> User | None:
        """Return a staff account linked to a Supabase subject."""
        statement = select(User).where(User.auth_subject == subject)
        return self.session.scalars(statement).first()

    def find_login(self, identifier: str) -> User | None:
        """Resolve a login handle that may be either a username or an email."""
        if "@" in identifier:
            return self.get_by_email(identifier)
        return self.get_by_username(identifier)

    def list(
        self,
        *,
        role: str | None = None,
        is_active: bool | None = None,
        search: str | None = None,
        limit: int = 50,
        offset: int = 0,
    ) -> tuple[list[User], int]:
        """Return a filtered page of staff accounts plus the total count."""
        filters = []
        if role is not None:
            filters.append(User.role == role)
        if is_active is not None:
            filters.append(User.is_active.is_(is_active))
        if search:
            pattern = f"%{search.casefold()}%"
            filters.append(
                or_(
                    func.lower(User.username).like(pattern),
                    func.lower(User.email).like(pattern),
                )
            )
        count_statement = select(func.count()).select_from(User).where(*filters)
        total = int(self.session.execute(count_statement).scalar_one())
        statement = (
            select(User)
            .where(*filters)
            .order_by(User.username)
            .limit(max(0, limit))
            .offset(max(0, offset))
        )
        return list(self.session.scalars(statement).all()), total

    def count_active_admins(self) -> int:
        """Count active administrators for the last-admin safety guard."""
        statement = select(func.count()).select_from(User).where(
            User.role == "ADMIN", User.is_active.is_(True)
        )
        return int(self.session.execute(statement).scalar_one())

    def set_last_login(self, user: User, now: datetime) -> None:
        """Record a successful sign-in timestamp."""
        user.last_login_at = now
        self.session.flush()


class UserSessionRepository:
    """Database access for opaque server-side sessions."""

    def __init__(self, session: Session) -> None:
        self.session = session

    def add(
        self,
        *,
        user_id: str,
        token_hash: str,
        csrf_hash: str,
        created_at: datetime,
        expires_at: datetime,
    ) -> UserSession:
        """Persist a hashed session token pair."""
        record = UserSession(
            user_id=user_id,
            token_hash=token_hash,
            csrf_hash=csrf_hash,
            created_at=created_at,
            last_seen_at=created_at,
            expires_at=expires_at,
        )
        self.session.add(record)
        self.session.flush()
        return record

    def get_by_token_hash(self, token_hash: str) -> UserSession | None:
        """Return the session matching a cookie token hash."""
        statement = select(UserSession).where(UserSession.token_hash == token_hash)
        return self.session.scalars(statement).first()

    def get(self, session_id: str) -> UserSession | None:
        """Return a session by identifier."""
        return self.session.get(UserSession, session_id)

    def list_for_user(self, user_id: str, *, active_only: bool = True) -> list[UserSession]:
        """List a user's sessions, newest first, optionally only live ones."""
        statement = select(UserSession).where(UserSession.user_id == user_id)
        if active_only:
            statement = statement.where(UserSession.revoked_at.is_(None))
        statement = statement.order_by(UserSession.created_at.desc())
        return list(self.session.scalars(statement).all())

    def count_active_by_user(
        self, now: datetime, user_ids: list[str]
    ) -> dict[str, int]:
        """Count live sessions for many users in one grouped query."""
        if not user_ids:
            return {}
        statement = (
            select(UserSession.user_id, func.count())
            .where(
                UserSession.user_id.in_(user_ids),
                UserSession.revoked_at.is_(None),
                UserSession.expires_at > now,
            )
            .group_by(UserSession.user_id)
        )
        return {user_id: int(count) for user_id, count in self.session.execute(statement)}

    def revoke(self, record: UserSession, now: datetime) -> None:
        """Revoke one session idempotently."""
        if record.revoked_at is None:
            record.revoked_at = now
            self.session.flush()

    def revoke_all_for_user(
        self, user_id: str, now: datetime, *, except_session_id: str | None = None
    ) -> int:
        """Revoke every live session for a user, optionally keeping one."""
        statement = update(UserSession).where(
            UserSession.user_id == user_id, UserSession.revoked_at.is_(None)
        )
        if except_session_id is not None:
            statement = statement.where(UserSession.id != except_session_id)
        result = self.session.execute(
            statement.values(revoked_at=now).execution_options(synchronize_session="fetch")
        )
        return int(result.rowcount or 0)


class AuthEventRepository:
    """Append-only authentication audit records; no update or delete methods exist."""

    def __init__(self, session: Session) -> None:
        self.session = session

    def add(
        self,
        *,
        event_type: str,
        occurred_at: datetime,
        actor_user_id: str | None = None,
        target_user_id: str | None = None,
        detail: str | None = None,
    ) -> AuthEvent:
        """Append one authentication event without secrets or patient data."""
        event = AuthEvent(
            event_type=event_type,
            actor_user_id=actor_user_id,
            target_user_id=target_user_id,
            detail=detail,
            occurred_at=occurred_at,
        )
        self.session.add(event)
        self.session.flush()
        return event

    def list(
        self,
        *,
        event_type: str | None = None,
        actor_user_id: str | None = None,
        limit: int = 100,
        offset: int = 0,
    ) -> tuple[list[AuthEvent], int]:
        """Return a filtered page of auth events plus the total count."""
        filters = []
        if event_type is not None:
            filters.append(AuthEvent.event_type == event_type)
        if actor_user_id is not None:
            filters.append(AuthEvent.actor_user_id == actor_user_id)
        count_statement = select(func.count()).select_from(AuthEvent).where(*filters)
        total = int(self.session.execute(count_statement).scalar_one())
        statement = (
            select(AuthEvent)
            .where(*filters)
            .order_by(AuthEvent.id.desc())
            .limit(max(0, limit))
            .offset(max(0, offset))
        )
        return list(self.session.scalars(statement).all()), total


class SettingsRepository:
    """Database access for runtime application settings."""

    def __init__(self, session: Session) -> None:
        self.session = session

    def list_all(self) -> list[AppSetting]:
        """Return every setting ordered by key."""
        return list(self.session.scalars(select(AppSetting).order_by(AppSetting.key)).all())

    def get(self, key: str) -> AppSetting | None:
        """Return one setting by key."""
        return self.session.get(AppSetting, key)

    def upsert(
        self, key: str, value: Any, now: datetime, updated_by: str | None
    ) -> AppSetting:
        """Insert or replace a setting value."""
        record = self.get(key)
        if record is None:
            record = AppSetting(key=key, value=value, updated_at=now, updated_by=updated_by)
            self.session.add(record)
        else:
            record.value = value
            record.updated_at = now
            record.updated_by = updated_by
        self.session.flush()
        return record
