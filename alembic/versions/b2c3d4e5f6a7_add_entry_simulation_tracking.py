"""Add simulation tracking columns to queue entries for auto-sim traceability.

Revision ID: b2c3d4e5f6a7
Revises: a1b2c3d4e5f6
Create Date: 2026-12-19 10:30:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "b2c3d4e5f6a7"
down_revision: str | Sequence[str] | None = "a1b2c3d4e5f6"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Add is_simulation/source columns and backfill from sim: ARRIVED events."""
    if op.get_bind().dialect.name == "sqlite":
        # Modern SQLite supports ADD COLUMN natively; batch mode would rebuild
        # the table and fail on the generated arrival_day column.
        op.execute("ALTER TABLE queue_entries ADD COLUMN is_simulation BOOLEAN NOT NULL DEFAULT 0")
        op.execute("ALTER TABLE queue_entries ADD COLUMN source VARCHAR(64)")
        op.execute("CREATE INDEX ix_entry_is_simulation ON queue_entries (is_simulation)")
    else:
        with op.batch_alter_table("queue_entries", schema=None) as batch_op:
            batch_op.add_column(
                sa.Column(
                    "is_simulation",
                    sa.Boolean(),
                    nullable=False,
                    server_default=sa.false(),
                )
            )
            batch_op.add_column(sa.Column("source", sa.String(length=64), nullable=True))
            batch_op.create_index("ix_entry_is_simulation", ["is_simulation"], unique=False)
    op.execute(
        sa.text(
            """
            UPDATE queue_entries
            SET is_simulation = true,
                source = (
                    SELECT e.detail
                    FROM queue_events e
                    WHERE e.entry_id = queue_entries.id
                      AND e.event_type = 'ARRIVED'
                      AND e.detail LIKE 'sim:%'
                    ORDER BY e.id
                    LIMIT 1
                )
            WHERE id IN (
                SELECT e.entry_id
                FROM queue_events e
                WHERE e.event_type = 'ARRIVED'
                  AND e.detail LIKE 'sim:%'
            )
            """
        )
    )


def downgrade() -> None:
    """Remove the simulation tracking index and columns."""
    if op.get_bind().dialect.name == "sqlite":
        op.execute("DROP INDEX ix_entry_is_simulation")
        op.execute("ALTER TABLE queue_entries DROP COLUMN source")
        op.execute("ALTER TABLE queue_entries DROP COLUMN is_simulation")
    else:
        with op.batch_alter_table("queue_entries", schema=None) as batch_op:
            batch_op.drop_index("ix_entry_is_simulation")
            batch_op.drop_column("source")
            batch_op.drop_column("is_simulation")