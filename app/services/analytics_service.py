"""Metrics calculated from persisted, anonymized queue-entry timestamps."""

from datetime import UTC, date, datetime
from typing import Any

import pandas as pd
from sqlalchemy.orm import Session

from app.repositories import QueueRepository

COLUMNS = (
    "ticket",
    "triage",
    "status",
    "arrived_at",
    "called_at",
    "started_at",
    "completed_at",
)
TRIAGE_NAMES = {1: "EMERGENCY", 2: "URGENT", 3: "ROUTINE"}


def _resolve_date_range(
    start_date: date | None,
    end_date: date | None,
) -> tuple[date, date]:
    """Default analytics queries to today (UTC) when no date range is provided."""
    today = datetime.now(UTC).date()
    start = start_date or end_date or today
    end = end_date or start_date or today
    return start, end


def load_entries_df(
    session: Session,
    start_date: date | None = None,
    end_date: date | None = None,
) -> pd.DataFrame:
    """Read queue records into the stable, analytics-only dataframe schema."""
    start, end = _resolve_date_range(start_date, end_date)
    rows = QueueRepository(session).list_entries(start_date=start, end_date=end)
    return pd.DataFrame(
        [
            {
                "ticket": row.ticket_code,
                "triage": row.triage_level,
                "status": row.status,
                "arrived_at": row.arrived_at,
                "called_at": row.called_at,
                "started_at": row.started_at,
                "completed_at": row.completed_at,
            }
            for row in rows
        ],
        columns=COLUMNS,
    )


class AnalyticsService:
    """Load persisted queue records and expose calculated administrative metrics."""

    def __init__(self, session: Session) -> None:
        self.session = session

    def summary(
        self,
        start_date: date | None = None,
        end_date: date | None = None,
    ) -> dict[str, Any]:
        """Return the current metric summary."""
        return summary(load_entries_df(self.session, start_date=start_date, end_date=end_date))

    def hourly(
        self,
        start_date: date | None = None,
        end_date: date | None = None,
    ) -> list[dict[str, Any]]:
        """Return current hourly arrivals and completions."""
        return hourly(load_entries_df(self.session, start_date=start_date, end_date=end_date))

    def entries_for_export(
        self,
        start_date: date | None = None,
        end_date: date | None = None,
    ) -> tuple[date, date, list[Any]]:
        """Return the resolved range and queue entries for a CSV export."""
        start, end = _resolve_date_range(start_date, end_date)
        rows = QueueRepository(self.session).list_entries(start_date=start, end_date=end)
        return start, end, rows


def _minutes(series: pd.Series) -> float | None:
    """Return a rounded mean for a non-empty duration series."""
    if series.empty:
        return None
    return round(float(series.mean()), 2)


def summary(df: pd.DataFrame) -> dict[str, Any]:
    """FR-12: calculate triage waits, service duration, throughput, and no-show rate."""
    data = df.copy()
    for column in ("arrived_at", "started_at", "completed_at"):
        if column not in data:
            data[column] = pd.Series(dtype="datetime64[ns]")
        data[column] = pd.to_datetime(data[column], errors="coerce")
    if data.empty:
        return {
            "total_entries": 0,
            "by_triage": {
                name: {
                    "count": 0,
                    "wait_mean_min": None,
                    "wait_median_min": None,
                    "wait_p90_min": None,
                }
                for name in TRIAGE_NAMES.values()
            },
            "service_mean_min": None,
            "throughput_per_hour": 0.0,
            "no_show_rate": 0.0,
        }

    started = data.dropna(subset=["started_at"]).copy()
    started["wait_min"] = (
        started["started_at"] - started["arrived_at"]
    ).dt.total_seconds() / 60
    by_triage: dict[str, dict[str, int | float | None]] = {}
    for level, name in TRIAGE_NAMES.items():
        wait = started.loc[started["triage"] == level, "wait_min"]
        by_triage[name] = {
            "count": int((data["triage"] == level).sum()),
            "wait_mean_min": _minutes(wait),
            "wait_median_min": round(float(wait.median()), 2) if not wait.empty else None,
            "wait_p90_min": round(float(wait.quantile(0.9)), 2) if not wait.empty else None,
        }

    done = data.dropna(subset=["completed_at"]).copy()
    service_rows = done.dropna(subset=["started_at"])
    service_minutes = (
        service_rows["completed_at"] - service_rows["started_at"]
    ).dt.total_seconds() / 60
    completed_count = int((data["status"] == "COMPLETED").sum())
    no_show_count = int((data["status"] == "NO_SHOW").sum())
    finished_count = completed_count + no_show_count
    return {
        "total_entries": int(len(data)),
        "by_triage": by_triage,
        "service_mean_min": _minutes(service_minutes),
        "throughput_per_hour": throughput(done),
        "no_show_rate": round(no_show_count / finished_count, 3) if finished_count else 0.0,
    }


def throughput(completed_df: pd.DataFrame) -> float:
    """Return completed visits per observed hour, or zero for a zero-length window."""
    if completed_df.empty or "completed_at" not in completed_df or "arrived_at" not in completed_df:
        return 0.0
    completed = completed_df.dropna(subset=["completed_at"])
    arrivals = completed["arrived_at"].dropna()
    if completed.empty or arrivals.empty:
        return 0.0
    elapsed_hours = (
        completed["completed_at"].max() - arrivals.min()
    ).total_seconds() / 3600
    if elapsed_hours <= 0:
        return 0.0
    return round(len(completed) / elapsed_hours, 2)


def hourly(df: pd.DataFrame) -> list[dict[str, Any]]:
    """Group arrivals and completed visits by naive-UTC hour."""
    if df.empty or "arrived_at" not in df:
        return []
    data = df.copy()
    data["arrived_at"] = pd.to_datetime(data["arrived_at"])
    if "completed_at" not in data:
        data["completed_at"] = pd.NaT
    data["hour"] = data["arrived_at"].dt.floor("h")
    arrivals = data.groupby("hour").size().rename("arrivals")
    completions = (
        data.dropna(subset=["completed_at"])
        .assign(hour=lambda values: pd.to_datetime(values["completed_at"]).dt.floor("h"))
        .groupby("hour")
        .size()
        .rename("completions")
    )
    counts = pd.concat([arrivals, completions], axis=1).fillna(0).astype(int).sort_index()
    return [
        {
            "hour": hour.isoformat(),
            "arrivals": int(row["arrivals"]),
            "completions": int(row["completions"]),
        }
        for hour, row in counts.iterrows()
    ]
