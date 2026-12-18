import uuid
from dataclasses import dataclass, replace
from typing import Literal

Status = Literal["pending", "running", "succeeded", "failed"]

ALLOWED: frozenset[tuple[Status, Status]] = frozenset(
    {("pending", "running"), ("running", "succeeded"), ("running", "failed")}
)


class InvalidTransition(Exception):
    pass


@dataclass(frozen=True)
class Run:
    id: str
    event_id: str
    request_id: str
    status: Status
    attempts: int


def new_run(event_id: str, request_id: str) -> Run:
    return Run(id=str(uuid.uuid4()), event_id=event_id, request_id=request_id, status="pending", attempts=0)


def transition(run: Run, to: Status) -> Run:
    """Return a new run with status `to`, or raise InvalidTransition and change nothing."""
    if (run.status, to) not in ALLOWED:
        raise InvalidTransition(f"A run cannot move from {run.status} to {to}.")
    return replace(run, status=to)
