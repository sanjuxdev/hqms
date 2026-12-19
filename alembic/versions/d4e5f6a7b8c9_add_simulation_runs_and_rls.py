"""Add simulation_runs table with PostgreSQL RLS and role revokes.

Revision ID: d4e5f6a7b8c9
Revises: c9d1e2f3a4b5
Create Date: 2026-12-14 23:00:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "d4e5f6a7b8c9"
down_revision: str | Sequence[str] | None = "c9d1e2f3a4b5"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Create simulation_runs table and lock down PostgreSQL RLS/privileges."""
    op.create_table(
        "simulation_runs",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("scenario", sa.String(length=32), nullable=False),
        sa.Column("seed", sa.Integer(), nullable=False),
        sa.Column("simulated_minutes", sa.Integer(), nullable=False),
        sa.Column("final_virtual_time", sa.DateTime(), nullable=False),
        sa.Column("metrics", sa.JSON(), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.CheckConstraint("simulated_minutes >= 0", name="ck_sim_run_minutes"),
        sa.PrimaryKeyConstraint("id"),
    )
    with op.batch_alter_table("simulation_runs", schema=None) as batch_op:
        batch_op.create_index(
            "ix_sim_runs_scenario_created", ["scenario", "created_at"], unique=False
        )

    if op.get_bind().dialect.name == "postgresql":
        op.execute(
            """
            DO $$
            DECLARE
                role_name TEXT;
                seq_name TEXT;
            BEGIN
                ALTER TABLE public.simulation_runs ENABLE ROW LEVEL SECURITY;

                SELECT pg_get_serial_sequence('public.simulation_runs', 'id') INTO seq_name;

                FOREACH role_name IN ARRAY ARRAY['anon', 'authenticated']
                LOOP
                    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
                        EXECUTE format(
                            'REVOKE ALL ON TABLE public.simulation_runs FROM %I',
                            role_name
                        );
                        IF seq_name IS NOT NULL THEN
                            EXECUTE format(
                                'REVOKE ALL ON SEQUENCE %s FROM %I',
                                seq_name,
                                role_name
                            );
                        END IF;
                    END IF;
                END LOOP;
            END $$;
            """
        )


def downgrade() -> None:
    """Drop simulation_runs index and table."""
    with op.batch_alter_table("simulation_runs", schema=None) as batch_op:
        batch_op.drop_index("ix_sim_runs_scenario_created")

    op.drop_table("simulation_runs")
