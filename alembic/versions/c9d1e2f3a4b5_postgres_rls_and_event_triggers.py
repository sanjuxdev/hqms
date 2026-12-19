"""PostgreSQL RLS, privilege revocation, and queue_events immutability triggers.

Revision ID: c9d1e2f3a4b5
Revises: bf2c1ebd2b6c
Create Date: 2026-12-14 22:30:00.000000
"""

from collections.abc import Sequence

from alembic import op

revision: str = "c9d1e2f3a4b5"
down_revision: str | Sequence[str] | None = "bf2c1ebd2b6c"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Enable RLS on public tables, lock down Supabase API roles, and guard queue_events."""
    if op.get_bind().dialect.name != "postgresql":
        return

    op.execute(
        """
        DO $$
        DECLARE
            tbl RECORD;
            role_name TEXT;
        BEGIN
            FOR tbl IN
                SELECT tablename
                FROM pg_tables
                WHERE schemaname = 'public'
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

            FOR tbl IN
                SELECT sequence_name
                FROM information_schema.sequences
                WHERE sequence_schema = 'public'
            LOOP
                FOREACH role_name IN ARRAY ARRAY['anon', 'authenticated']
                LOOP
                    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
                        EXECUTE format(
                            'REVOKE ALL ON SEQUENCE public.%I FROM %I',
                            tbl.sequence_name,
                            role_name
                        );
                    END IF;
                END LOOP;
            END LOOP;
        END $$;
        """
    )

    op.execute(
        """
        CREATE OR REPLACE FUNCTION public.reject_queue_events_mutation()
        RETURNS trigger
        LANGUAGE plpgsql
        AS $$
        BEGIN
            RAISE EXCEPTION 'queue_events is append-only; % is not allowed', TG_OP;
        END;
        $$;

        DROP TRIGGER IF EXISTS trg_queue_events_no_update ON public.queue_events;
        CREATE TRIGGER trg_queue_events_no_update
            BEFORE UPDATE ON public.queue_events
            FOR EACH ROW
            EXECUTE FUNCTION public.reject_queue_events_mutation();

        DROP TRIGGER IF EXISTS trg_queue_events_no_delete ON public.queue_events;
        CREATE TRIGGER trg_queue_events_no_delete
            BEFORE DELETE ON public.queue_events
            FOR EACH ROW
            EXECUTE FUNCTION public.reject_queue_events_mutation();

        DROP TRIGGER IF EXISTS trg_queue_events_no_truncate ON public.queue_events;
        CREATE TRIGGER trg_queue_events_no_truncate
            BEFORE TRUNCATE ON public.queue_events
            FOR EACH STATEMENT
            EXECUTE FUNCTION public.reject_queue_events_mutation();
        """
    )


def downgrade() -> None:
    """Remove queue_events triggers and disable RLS on public tables."""
    if op.get_bind().dialect.name != "postgresql":
        return

    op.execute(
        """
        DROP TRIGGER IF EXISTS trg_queue_events_no_truncate ON public.queue_events;
        DROP TRIGGER IF EXISTS trg_queue_events_no_delete ON public.queue_events;
        DROP TRIGGER IF EXISTS trg_queue_events_no_update ON public.queue_events;
        DROP FUNCTION IF EXISTS public.reject_queue_events_mutation();

        DO $$
        DECLARE
            tbl RECORD;
        BEGIN
            FOR tbl IN
                SELECT tablename
                FROM pg_tables
                WHERE schemaname = 'public'
            LOOP
                EXECUTE format('ALTER TABLE public.%I DISABLE ROW LEVEL SECURITY', tbl.tablename);
            END LOOP;
        END $$;
        """
    )
