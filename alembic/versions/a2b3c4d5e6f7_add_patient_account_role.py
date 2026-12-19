"""Allow the PATIENT role so public welcome-page accounts can sign in.

Revision ID: a2b3c4d5e6f7
Revises: b2c3d4e5f6a7
Create Date: 2026-12-19 18:10:00.000000
"""

from collections.abc import Sequence

from alembic import op

revision: str = "a2b3c4d5e6f7"
down_revision: str | Sequence[str] | None = "b2c3d4e5f6a7"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Extend the user role constraint with the non-staff PATIENT role."""
    with op.batch_alter_table("users", schema=None) as batch_op:
        batch_op.drop_constraint("ck_user_role", type_="check")
        batch_op.create_check_constraint(
            "ck_user_role",
            "role IN ('ADMIN','RECEPTIONIST','DOCTOR','VIEWER','PATIENT')",
        )


def downgrade() -> None:
    """Restore the staff-only role constraint, removing any patient accounts first."""
    op.execute("DELETE FROM users WHERE role = 'PATIENT'")
    with op.batch_alter_table("users", schema=None) as batch_op:
        batch_op.drop_constraint("ck_user_role", type_="check")
        batch_op.create_check_constraint(
            "ck_user_role",
            "role IN ('ADMIN','RECEPTIONIST','DOCTOR','VIEWER')",
        )
