"""Add synthetic patient gender on queue entries for live waiting-room avatars.

Revision ID: a1b2c3d4e5f6
Revises: f6a7b8c9d0e1
Create Date: 2026-12-18 09:55:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "a1b2c3d4e5f6"
down_revision: str | Sequence[str] | None = "f6a7b8c9d0e1"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Add a synthetic avatar gender label and backfill existing anonymous entries."""
    with op.batch_alter_table("queue_entries", schema=None) as batch_op:
        batch_op.add_column(
            sa.Column(
                "patient_gender",
                sa.String(length=8),
                nullable=False,
                server_default="OTHER",
            )
        )
        batch_op.create_check_constraint(
            "ck_entry_patient_gender",
            "patient_gender IN ('FEMALE','MALE','OTHER')",
        )
    op.execute(
        sa.text(
            """
            UPDATE queue_entries
            SET patient_gender = CASE
                WHEN substr(patient_id, 1, 1) IN ('0','2','4','6','8','a','c','e') THEN 'FEMALE'
                ELSE 'MALE'
            END
            """
        )
    )


def downgrade() -> None:
    """Remove the synthetic avatar gender column and its check constraint."""
    with op.batch_alter_table("queue_entries", schema=None) as batch_op:
        batch_op.drop_constraint("ck_entry_patient_gender", type_="check")
        batch_op.drop_column("patient_gender")
