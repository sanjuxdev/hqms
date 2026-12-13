"""Environment-backed HQMS settings."""

import os


class Settings:
    """Application settings loaded from environment variables."""

    db_url: str = os.getenv("HQMS_DB_URL", "sqlite:///./hqms.db")
    grace_minutes: int = int(os.getenv("HQMS_GRACE_MINUTES", "10"))
    aging_minutes: int = int(os.getenv("HQMS_AGING_MINUTES", "60"))
    dev_enabled: bool = os.getenv("HQMS_DEV", "0") == "1"


settings = Settings()
