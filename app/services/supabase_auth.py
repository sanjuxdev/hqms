"""Server-mediated Supabase Auth adapter.

The browser never receives a Supabase key. FastAPI holds the anon/service keys
and exchanges credentials or OAuth codes on the server, then issues its own
opaque session cookie.
"""

from __future__ import annotations

from dataclasses import dataclass
from urllib.parse import urlencode

import httpx

from app.config import settings
from app.errors import InvalidCredentials, InvalidInput


@dataclass(frozen=True)
class SupabaseIdentity:
    """Verified Supabase identity projected into local account fields."""

    subject: str
    email: str


class SupabaseAuthAdapter:
    """Thin, timeout-bounded adapter around the Supabase Auth REST API."""

    def __init__(self, *, timeout: float = 8.0) -> None:
        self.timeout = timeout

    @property
    def configured(self) -> bool:
        """True when a server-side Supabase URL and anon key are present."""
        return bool(settings.supabase_url and settings.supabase_anon_key)

    def _require_config(self) -> None:
        if not self.configured:
            raise InvalidInput("Supabase authentication is not configured")

    def sign_in(self, email: str, password: str) -> SupabaseIdentity:
        """Exchange email/password for a verified Supabase identity."""
        self._require_config()
        try:
            response = httpx.post(
                f"{settings.supabase_url}/auth/v1/token",
                params={"grant_type": "password"},
                json={"email": email, "password": password},
                headers={
                    "apikey": settings.supabase_anon_key,
                    "Content-Type": "application/json",
                },
                timeout=self.timeout,
            )
        except httpx.HTTPError as exc:
            raise InvalidCredentials("Authentication service is unreachable") from exc
        if response.status_code != 200:
            raise InvalidCredentials("Those details do not match an active account")
        payload = response.json()
        user = payload.get("user") or {}
        subject = user.get("id")
        resolved_email = user.get("email") or email
        if not subject:
            raise InvalidCredentials("Authentication service returned no identity")
        return SupabaseIdentity(subject=str(subject), email=str(resolved_email))

    def authorize_url(
        self, *, redirect_to: str, state: str, code_challenge: str | None = None
    ) -> str:
        """Build the Supabase OAuth authorize URL for a server callback."""
        self._require_config()
        params = {
            "provider": "google",
            "redirect_to": redirect_to,
            "state": state,
        }
        if code_challenge:
            params["code_challenge"] = code_challenge
            params["code_challenge_method"] = "s256"
        query = urlencode(params)
        return f"{settings.supabase_url}/auth/v1/authorize?{query}"

    def exchange_code(self, code: str, *, code_verifier: str | None = None) -> SupabaseIdentity:
        """Exchange an OAuth authorization code for a verified identity."""
        self._require_config()
        payload: dict[str, str] = {"auth_code": code}
        if code_verifier:
            payload["code_verifier"] = code_verifier
        try:
            response = httpx.post(
                f"{settings.supabase_url}/auth/v1/token",
                params={"grant_type": "pkce"},
                json=payload,
                headers={
                    "apikey": settings.supabase_anon_key,
                    "Content-Type": "application/json",
                },
                timeout=self.timeout,
            )
        except httpx.HTTPError as exc:
            raise InvalidCredentials("Authentication service is unreachable") from exc
        if response.status_code != 200:
            raise InvalidCredentials("OAuth code could not be verified")
        user = (response.json().get("user") or {})
        subject = user.get("id")
        email = user.get("email")
        if not subject or not email:
            raise InvalidCredentials("Authentication service returned no identity")
        return SupabaseIdentity(subject=str(subject), email=str(email))
