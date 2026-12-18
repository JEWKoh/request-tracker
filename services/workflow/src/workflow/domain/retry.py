from dataclasses import dataclass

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
