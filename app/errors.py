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
