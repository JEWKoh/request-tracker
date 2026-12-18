import dataclasses

from workflow.domain.run import Run


class FakeRunStore:
    """In-memory RunStore. `saves` records every saved run, in order."""

    def __init__(self) -> None:
        self.runs: dict[str, Run] = {}
        self.events: dict[str, object] = {}
        self.saves: list[Run] = []

    def add(self, run: Run, event: object) -> None:
        self.runs[run.id] = run
        self.events[run.id] = event

    def get(self, run_id: str) -> Run:
        return self.runs[run_id]

    def event_for(self, run_id: str) -> object:
        return self.events[run_id]

    def save(self, run: Run) -> None:
        self.runs[run.id] = run
        self.saves.append(dataclasses.replace(run))


class FakeSleep:
    """A sleep that returns at once and records each wait."""

    def __init__(self) -> None:
        self.waits: list[float] = []

    async def __call__(self, seconds: float) -> None:
        self.waits.append(seconds)


class ScriptedHandler:
    """A handler that returns the given outcomes in order, and records its calls."""

    def __init__(self, *outcomes: object, applies: bool = True, on_call=None) -> None:
        self._outcomes = list(outcomes)
        self._applies = applies
        self._on_call = on_call
        self.calls: list[object] = []

    def applies(self, event: object) -> bool:
        return self._applies

    async def handle(self, event: object) -> object:
        self.calls.append(event)
        if self._on_call is not None:
            self._on_call(len(self.calls))
        return self._outcomes.pop(0)


class RecordingScheduler:
    """A scheduler that only records which runs were scheduled, and whether it was cancelled."""

    def __init__(self) -> None:
        self.scheduled: list[str] = []
        self.cancelled = False

    def schedule(self, run_id: str) -> None:
        self.scheduled.append(run_id)

    async def cancel_all(self) -> None:
        self.cancelled = True
