"""Add staff auth tables, RLS, revokes, and append-only auth-event triggers.

Revision ID: e5f6a7b8c9d0
Revises: d4e5f6a7b8c9
Create Date: 2026-12-15 00:30:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "e5f6a7b8c9d0"
down_revision: str | Sequence[str] | None = "d4e5f6a7b8c9"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Create users, sessions, auth_events, and app_settings with safety guards."""
    op.create_table(
        "users",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("auth_subject", sa.String(length=128), nullable=True),
        sa.Column("username", sa.String(length=64), nullable=False),
        sa.Column("email", sa.String(length=255), nullable=True),
        sa.Column("password_hash", sa.String(length=255), nullable=True),
        sa.Column("role", sa.String(length=16), nullable=False),
        sa.Column("doctor_id", sa.Integer(), nullable=True),
        sa.Column("is_active", sa.Boolean(), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("last_login_at", sa.DateTime(), nullable=True),
        sa.CheckConstraint(
            "role IN ('ADMIN','RECEPTIONIST','DOCTOR','VIEWER')", name="ck_user_role"
        ),
        sa.ForeignKeyConstraint(["doctor_id"], ["doctors.id"]),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("auth_subject"),
        sa.UniqueConstraint("username"),
        sa.UniqueConstraint("email"),
    )
    op.create_index("ix_users_role", "users", ["role"], unique=False)

    op.create_table(
        "sessions",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("user_id", sa.String(length=36), nullable=False),
        sa.Column("token_hash", sa.String(length=64), nullable=False),
        sa.Column("csrf_hash", sa.String(length=64), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("last_seen_at", sa.DateTime(), nullable=False),
        sa.Column("expires_at", sa.DateTime(), nullable=False),
        sa.Column("revoked_at", sa.DateTime(), nullable=True),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"]),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_sessions_token_hash", "sessions", ["token_hash"], unique=True)
    op.create_index("ix_sessions_expires_at", "sessions", ["expires_at"], unique=False)
    op.create_index("ix_sessions_user_id", "sessions", ["user_id"], unique=False)

    op.create_table(
        "auth_events",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("event_type", sa.String(length=32), nullable=False),
        sa.Column("actor_user_id", sa.String(length=36), nullable=True),
        sa.Column("target_user_id", sa.String(length=36), nullable=True),
        sa.Column("detail", sa.String(length=512), nullable=True),
        sa.Column("occurred_at", sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(["actor_user_id"], ["users.id"]),
        sa.ForeignKeyConstraint(["target_user_id"], ["users.id"]),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_auth_events_occurred_at", "auth_events", ["occurred_at"], unique=False)
    op.create_index("ix_auth_events_type", "auth_events", ["event_type"], unique=False)

    op.create_table(
        "app_settings",
        sa.Column("key", sa.String(length=64), nullable=False),
        sa.Column("value", sa.JSON(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.Column("updated_by", sa.String(length=36), nullable=True),
        sa.ForeignKeyConstraint(["updated_by"], ["users.id"]),
        sa.PrimaryKeyConstraint("key"),
    )

    if op.get_bind().dialect.name != "postgresql":
        return

    op.execute(
        """
        DO $$
        DECLARE
            tbl RECORD;
            role_name TEXT;
            seq_name TEXT;
        BEGIN
            FOR tbl IN
                SELECT tablename FROM pg_tables
                WHERE schemaname = 'public'
                  AND tablename IN ('users', 'sessions', 'auth_events', 'app_settings')
            LOOP
                EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tbl.tablename);
                FOREACH role_name IN ARRAY ARRAY['anon', 'authenticated']
                LOOP
                    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
                        EXECUTE format(
                            'REVOKE ALL ON TABLE public.%I FROM %I',
                            tbl.tablename,
                            role_name
                        );
                    END IF;
                END LOOP;
            END LOOP;

            SELECT pg_get_serial_sequence('public.auth_events', 'id') INTO seq_name;
            FOREACH role_name IN ARRAY ARRAY['anon', 'authenticated']
            LOOP
                IF seq_name IS NOT NULL AND EXISTS (
                    SELECT 1 FROM pg_roles WHERE rolname = role_name
                ) THEN
                    EXECUTE format('REVOKE ALL ON SEQUENCE %s FROM %I', seq_name, role_name);
                END IF;
            END LOOP;
        END $$;
        """
    )

    op.execute(
        """
        CREATE OR REPLACE FUNCTION public.reject_auth_events_mutation()
        RETURNS trigger
        LANGUAGE plpgsql
        AS $$
        BEGIN
            RAISE EXCEPTION 'auth_events is append-only; % is not allowed', TG_OP;
        END;
        $$;

        DROP TRIGGER IF EXISTS trg_auth_events_no_update ON public.auth_events;
        CREATE TRIGGER trg_auth_events_no_update
            BEFORE UPDATE ON public.auth_events
            FOR EACH ROW EXECUTE FUNCTION public.reject_auth_events_mutation();

        DROP TRIGGER IF EXISTS trg_auth_events_no_delete ON public.auth_events;
        CREATE TRIGGER trg_auth_events_no_delete
            BEFORE DELETE ON public.auth_events
            FOR EACH ROW EXECUTE FUNCTION public.reject_auth_events_mutation();

        DROP TRIGGER IF EXISTS trg_auth_events_no_truncate ON public.auth_events;
        CREATE TRIGGER trg_auth_events_no_truncate
            BEFORE TRUNCATE ON public.auth_events
            FOR EACH STATEMENT EXECUTE FUNCTION public.reject_auth_events_mutation();
        """
    )


def downgrade() -> None:
    """Remove auth-event guards and all four auth tables."""
    if op.get_bind().dialect.name == "postgresql":
        op.execute(
            """
            DROP TRIGGER IF EXISTS trg_auth_events_no_truncate ON public.auth_events;
            DROP TRIGGER IF EXISTS trg_auth_events_no_delete ON public.auth_events;
            DROP TRIGGER IF EXISTS trg_auth_events_no_update ON public.auth_events;
            DROP FUNCTION IF EXISTS public.reject_auth_events_mutation();
            """
        )

    op.drop_table("app_settings")
    op.drop_index("ix_auth_events_type", table_name="auth_events")
    op.drop_index("ix_auth_events_occurred_at", table_name="auth_events")
    op.drop_table("auth_events")
    op.drop_index("ix_sessions_user_id", table_name="sessions")
    op.drop_index("ix_sessions_expires_at", table_name="sessions")
    op.drop_index("ix_sessions_token_hash", table_name="sessions")
    op.drop_table("sessions")
    op.drop_index("ix_users_role", table_name="users")
    op.drop_table("users")
