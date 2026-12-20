from typing import Protocol

import httpx

from workflow.domain.event import CreatedEvent
from workflow.domain.retry import Failed, NothingToDo, HistoryAnswer, Outcome, classify
from workflow.services.history_client import HistoryClient


class Handler(Protocol):
    """One automation rule. A new rule is a new Handler, and the runner does not change."""

    def applies(self, event: CreatedEvent) -> bool: ...

    async def handle(self, event: CreatedEvent) -> Outcome: ...


class HighPriorityHandler:
    """Assigns a new high priority request to on-call."""

    def __init__(self, client: HistoryClient) -> None:
        self._client = client

    def applies(self, event: CreatedEvent) -> bool:
        return event.changes.priority == "high"

    async def handle(self, event: CreatedEvent) -> Outcome:
        # BREAK CHECK, never merged: return without calling history.
        return NothingToDo()
        result: HistoryAnswer | httpx.TransportError
        try:
            result = await self._client.assign_on_call(event.requestId)
        except httpx.TransportError as error:
            result = error
        except httpx.HTTPError as error:
            # Not a network error, for example a response with a broken content encoding. It is not retried.
            return Failed(type(error).__name__)
        return classify(result, event.requestId)
