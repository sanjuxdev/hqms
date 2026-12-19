"""Environment-backed HQMS settings."""

import math
import os

from dotenv import load_dotenv

if os.getenv("HQMS_DISABLE_DOTENV", "0") != "1":
    load_dotenv()


class Settings:
    """Application settings loaded from environment variables."""

    def __init__(self) -> None:
        """Reject invalid operational thresholds before serving requests."""
        self.db_url = os.getenv("HQMS_DB_URL") or "sqlite:///./hqms.db"
        self.grace_minutes = int(os.getenv("HQMS_GRACE_MINUTES", "10"))
        self.aging_minutes = int(os.getenv("HQMS_AGING_MINUTES", "60"))
        self.dev_enabled = os.getenv("HQMS_DEV", "0") == "1"
        if self.grace_minutes < 0 or self.aging_minutes < 0:
            raise ValueError("HQMS grace and aging minutes must be non-negative")

        self.auth_mode = os.getenv("HQMS_AUTH_MODE", "local").strip().lower()
        if self.auth_mode not in {"local", "supabase"}:
            raise ValueError("HQMS_AUTH_MODE must be 'local' or 'supabase'")
        self.session_ttl_days = int(os.getenv("HQMS_SESSION_TTL_DAYS", "30"))
        self.auth_event_retention_days = int(os.getenv("HQMS_AUTH_EVENT_RETENTION_DAYS", "365"))
        if self.session_ttl_days < 1 or self.auth_event_retention_days < 1:
            raise ValueError("Session and auth-event retention must be positive")
        self.cookie_secure = os.getenv("HQMS_COOKIE_SECURE", "0") == "1"
        self.kiosk_key = os.getenv("HQMS_KIOSK_KEY") or None
        self.login_rate_limit = int(os.getenv("HQMS_LOGIN_RATE_LIMIT", "5"))
        self.login_rate_window_seconds = int(os.getenv("HQMS_LOGIN_RATE_WINDOW", "60"))
        self.supabase_url = os.getenv("SUPABASE_URL", "").rstrip("/")
        self.supabase_anon_key = os.getenv("SUPABASE_ANON_KEY", "")
        self.supabase_service_role_key = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "")
        self.demo_password = os.getenv("HQMS_DEMO_PASSWORD", "hqms-demo-1234")
        self.demo_emails = os.getenv("HQMS_DEMO_EMAIL_DOMAIN", "hqms.local")

        self.sim_max_sessions = int(os.getenv("HQMS_SIM_MAX_SESSIONS", "20"))
        self.sim_idle_ttl_seconds = float(os.getenv("HQMS_SIM_IDLE_TTL_SECONDS", "900"))
        if self.sim_max_sessions < 1:
            raise ValueError("HQMS_SIM_MAX_SESSIONS must be at least 1")
        if not math.isfinite(self.sim_idle_ttl_seconds) or self.sim_idle_ttl_seconds <= 0:
            raise ValueError("HQMS_SIM_IDLE_TTL_SECONDS must be positive")


settings = Settings()
