"""Environment-backed HQMS settings."""

import os


class Settings:
    """Application settings loaded from environment variables."""

    def __init__(self) -> None:
        """Reject invalid operational thresholds before serving requests."""
        self.db_url = os.getenv("HQMS_DB_URL", "sqlite:///./hqms.db")
        self.grace_minutes = int(os.getenv("HQMS_GRACE_MINUTES", "10"))
        self.aging_minutes = int(os.getenv("HQMS_AGING_MINUTES", "60"))
        self.dev_enabled = os.getenv("HQMS_DEV", "0") == "1"
        if self.grace_minutes < 0 or self.aging_minutes < 0:
            raise ValueError("HQMS grace and aging minutes must be non-negative")




settings = Settings()
