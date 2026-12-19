"""Add append-only queue-event detail and priority-change event support.

Revision ID: f6a7b8c9d0e1
Revises: e5f6a7b8c9d0
Create Date: 2026-12-15 01:00:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "f6a7b8c9d0e1"
down_revision: str | Sequence[str] | None = "e5f6a7b8c9d0"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Add the event detail column and widen event_type for prioritisation."""
    op.add_column(
        "queue_events",
        sa.Column("detail", sa.String(length=64), nullable=True),
    )
    op.alter_column(
        "queue_events",
        "event_type",
        existing_type=sa.String(length=12),
        type_=sa.String(length=24),
        existing_nullable=False,
    )


def downgrade() -> None:
    """Drop the detail column; keep the wider event type for existing audit rows."""
    op.drop_column("queue_events", "detail")
