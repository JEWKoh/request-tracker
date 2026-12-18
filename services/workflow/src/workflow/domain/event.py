from typing import Annotated, Literal
from uuid import UUID

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, StringConstraints


class _Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)


class CreatedChanges(_Strict):
    title: Annotated[str, StringConstraints(min_length=1, max_length=200)]
    priority: Literal["low", "normal", "high"]
    status: Literal["open", "in_progress", "done"]
    assignee: Annotated[str, StringConstraints(min_length=1, max_length=50)] | None


class CreatedEvent(_Strict):
    """workflow's own copy of the Event contract, narrowed to request.created."""

    id: UUID
    seq: Annotated[int, Field(ge=1)]
    requestId: UUID
    type: Literal["request.created"]
    actor: Literal["Alice", "Bob", "workflow"]
    at: AwareDatetime
    changes: CreatedChanges


class AssignedChanges(_Strict):
    assignee: Literal["on-call"]


class AssignedEvent(_Strict):
    """The request.updated event that history returns for the on-call assignment."""

    id: UUID
    seq: Annotated[int, Field(ge=1)]
    requestId: UUID
    type: Literal["request.updated"]
    actor: Literal["workflow"]
    at: AwareDatetime
    changes: AssignedChanges
