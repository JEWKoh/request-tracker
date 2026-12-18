from typing import Protocol

from workflow.domain.run import Run


class RunStore(Protocol):
    def get(self, run_id: str) -> Run: ...

    def event_for(self, run_id: str) -> object: ...

    def save(self, run: Run) -> None: ...
