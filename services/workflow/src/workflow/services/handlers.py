from typing import Protocol

from workflow.domain.retry import Outcome


class Handler(Protocol):
    """One automation rule. A new rule is a new Handler, and the runner does not change."""

    def applies(self, event: object) -> bool: ...

    async def handle(self, event: object) -> Outcome: ...
