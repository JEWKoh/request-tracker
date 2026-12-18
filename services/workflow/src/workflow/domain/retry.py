import re
from dataclasses import dataclass
from uuid import UUID

import httpx
from pydantic import ValidationError

from workflow.domain.event import AssignedEvent

MAX_ATTEMPTS = 3
BACKOFF_SECONDS = (1, 2)
MAX_RETRY_AFTER_SECONDS = 30


# What one attempt produced.
@dataclass(frozen=True)
class Ok:
    pass


@dataclass(frozen=True)
class NothingToDo:
    pass


@dataclass(frozen=True)
class NoRule:
    pass


@dataclass(frozen=True)
class Failed:
    reason: str = ""


@dataclass(frozen=True)
class RetryLater:
    retry_after: int | None = None
    reason: str = ""


Outcome = Ok | NothingToDo | NoRule | Failed | RetryLater


# What the runner does next.
@dataclass(frozen=True)
class Succeed:
    pass


@dataclass(frozen=True)
class Fail:
    reason: str = ""


@dataclass(frozen=True)
class Retry:
    wait: int


Decision = Succeed | Fail | Retry


def decide(outcome: Outcome, attempts: int) -> Decision:
    """Choose the next step after attempt number `attempts`. Pure: it never waits or reads a clock."""
    match outcome:
        case Ok() | NothingToDo() | NoRule():
            return Succeed()
        case Failed(reason):
            return Fail(reason)
        case RetryLater(retry_after, reason):
            if attempts >= MAX_ATTEMPTS:
                return Fail(reason)
            if retry_after is not None:
                return Retry(min(retry_after, MAX_RETRY_AFTER_SECONDS))
            return Retry(BACKOFF_SECONDS[attempts - 1])


@dataclass(frozen=True)
class HistoryAnswer:
    """What history answered: only the status, the Retry-After header and the body are kept."""

    status: int
    retry_after: str | None
    body: bytes


WHOLE_SECONDS = re.compile(r"[0-9]+")
INVALID_RESPONSE = "history returned an invalid response"


def classify(result: HistoryAnswer | httpx.TransportError, request_id: UUID) -> Outcome:
    """Turn one history answer, or the network error in its place, into an outcome."""
    if isinstance(result, httpx.TransportError):
        # This includes the 5-second timeout.
        return RetryLater(reason=type(result).__name__)
    status = result.status
    if status >= 500:
        return RetryLater(reason=str(status))
    if status == 429:
        value = (result.retry_after or "").strip()
        seconds = int(value) if WHOLE_SECONDS.fullmatch(value) else None
        return RetryLater(retry_after=seconds, reason=str(status))
    if status == 409:
        return NothingToDo()
    if status == 200:
        try:
            event = AssignedEvent.model_validate_json(result.body)
        except ValidationError:
            return Failed(INVALID_RESPONSE)
        return Ok() if event.requestId == request_id else Failed(INVALID_RESPONSE)
    # A redirect is never followed, and any other status means the change was refused.
    return Failed(str(status))
