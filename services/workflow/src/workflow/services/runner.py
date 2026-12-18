import asyncio
import logging
from collections.abc import Awaitable, Callable, Sequence
from dataclasses import replace

from workflow.domain.event import CreatedEvent
from workflow.domain.retry import MAX_ATTEMPTS, Fail, NoRule, Ok, Outcome, Retry, Succeed, decide
from workflow.domain.run import Run, transition
from workflow.repositories.run_store import RunStore
from workflow.services.handlers import Handler


class Runner:
    def __init__(
        self,
        store: RunStore,
        handlers: Sequence[Handler],
        sleep: Callable[[float], Awaitable[None]],
        logger: logging.Logger,
    ) -> None:
        self._store = store
        self._handlers = handlers
        self._sleep = sleep
        self._logger = logger

    async def run(self, run_id: str) -> None:
        run = self._store.get(run_id)
        event = self._store.event_for(run_id)
        if run.status == "pending":
            run = self._save(transition(run, "running"))
        while True:
            if run.attempts >= MAX_ATTEMPTS:
                # Only reached when a run is resumed after a restart with no attempts left.
                self._fail(run, "no attempts left after a restart")
                return
            # `attempts` is saved before the handler is called.
            run = self._save(replace(run, attempts=run.attempts + 1))
            try:
                outcome = await self._attempt(event)
            except Exception as error:
                # The reason is the error name only, so no detail of the error reaches the log.
                self._fail(run, type(error).__name__)
                return
            decision = decide(outcome, run.attempts)
            match decision:
                case Succeed():
                    self._save(transition(run, "succeeded"))
                    return
                case Fail(reason):
                    self._fail(run, reason)
                    return
                case Retry(wait):
                    await self._sleep(wait)

    async def _attempt(self, event: CreatedEvent) -> Outcome:
        applicable = [handler for handler in self._handlers if handler.applies(event)]
        if not applicable:
            return NoRule()
        for handler in applicable:
            outcome = await handler.handle(event)
            if not isinstance(outcome, Ok):
                return outcome
        return Ok()

    def _fail(self, run: Run, reason: str) -> None:
        self._save(transition(run, "failed"))
        self._logger.error("Run %s failed after %d attempts: %s", run.id, run.attempts, reason)

    def _save(self, run: Run) -> Run:
        self._store.save(run)
        return run


class TaskScheduler:
    """Runs each scheduled run as an asyncio task, and cancels the tasks that are still running on shutdown."""

    def __init__(self, runner: Runner, logger: logging.Logger) -> None:
        self._runner = runner
        self._logger = logger
        self._tasks: set[asyncio.Task[None]] = set()

    def schedule(self, run_id: str) -> None:
        task = asyncio.create_task(self._run(run_id))
        self._tasks.add(task)
        task.add_done_callback(self._tasks.discard)

    async def cancel_all(self) -> None:
        tasks = list(self._tasks)
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)

    async def _run(self, run_id: str) -> None:
        try:
            await self._runner.run(run_id)
        except Exception:
            self._logger.error("Run %s stopped with an unexpected error.", run_id, exc_info=True)
