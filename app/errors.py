"""Domain errors mapped to HTTP responses by the API layer."""


class QueueError(Exception):
    """Base class for expected queue operation failures."""

    code = "QUEUE_ERROR"


class NotFound(QueueError):
    """Requested queue or doctor resource does not exist."""

    code = "NOT_FOUND"


class InvalidTransition(QueueError):
    """Requested state transition is not allowed."""

    code = "INVALID_TRANSITION"


class DoctorBusy(QueueError):
    """Doctor already owns an active patient."""

    code = "DOCTOR_BUSY"


class QueueEmpty(QueueError):
    """No waiting ticket could be claimed."""

    code = "QUEUE_EMPTY"


class SessionLimitReached(QueueError):
    """Maximum number of live simulation sessions is already active."""

    code = "SESSION_LIMIT_REACHED"


class Unauthenticated(QueueError):
    """Request has no valid staff session."""

    code = "UNAUTHENTICATED"


class Forbidden(QueueError):
    """Authenticated user lacks the role or scope for this action."""

    code = "FORBIDDEN"


class InvalidCredentials(Unauthenticated):
    """Sign-in details do not match an active account."""

    code = "INVALID_CREDENTIALS"


class RateLimited(QueueError):
    """Too many failed sign-in attempts in the current window."""

    code = "RATE_LIMITED"


class Conflict(QueueError):
    """Request conflicts with existing records or a safety rule."""

    code = "CONFLICT"


class InvalidInput(QueueError):
    """Request violates a business validation rule."""

    code = "VALIDATION_ERROR"
