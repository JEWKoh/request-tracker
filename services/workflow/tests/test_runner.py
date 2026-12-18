import dataclasses
import logging

import pytest

from fakes import FakeRunStore, FakeSleep, ScriptedHandler
from workflow.domain.retry import Failed, Ok, RetryLater
from workflow.domain.run import new_run
from workflow.services.runner import Runner

EVENT = object()


def runner_with(handlers, store=None, sleep=None, run=None):
    store = store or FakeRunStore()
    sleep = sleep or FakeSleep()
    run = run or new_run(event_id="event-1", request_id="request-1")
    store.add(run, EVENT)
    return Runner(store, handlers, sleep, logging.getLogger("workflow")), store, sleep, run


@pytest.mark.anyio
async def test_T_3_12_a_run_that_is_retried_twice_and_then_succeeds():
    handler = ScriptedHandler(RetryLater(reason="503"), RetryLater(reason="503"), Ok())
    runner, store, sleep, run = runner_with([handler])

    await runner.run(run.id)

    assert store.get(run.id).status == "succeeded"
    assert store.get(run.id).attempts == 3
    assert sleep.waits == [1, 2]
    assert len(handler.calls) == 3


@pytest.mark.anyio
async def test_T_3_13_a_run_that_is_always_retried_fails_after_three_attempts():
    handler = ScriptedHandler(RetryLater(reason="503"), RetryLater(reason="503"), RetryLater(reason="503"))
    runner, store, sleep, run = runner_with([handler])

    await runner.run(run.id)

    assert store.get(run.id).status == "failed"
    assert store.get(run.id).attempts == 3
    assert sleep.waits == [1, 2]
    assert len(handler.calls) == 3


@pytest.mark.anyio
async def test_T_3_14_a_failed_outcome_fails_the_run_at_once_without_a_wait():
    handler = ScriptedHandler(Failed(reason="404"))
    runner, store, sleep, run = runner_with([handler])

    await runner.run(run.id)

    assert store.get(run.id).status == "failed"
    assert store.get(run.id).attempts == 1
    assert sleep.waits == []


@pytest.mark.anyio
async def test_T_3_15_a_run_with_no_applicable_handler_succeeds_with_one_attempt():
    handler = ScriptedHandler(Ok(), applies=False)
    runner, store, sleep, run = runner_with([handler])

    await runner.run(run.id)

    assert store.get(run.id).status == "succeeded"
    assert store.get(run.id).attempts == 1
    assert handler.calls == []


@pytest.mark.anyio
async def test_T_3_16_attempts_are_saved_before_each_handler_call_and_the_status_after_it():
    store = FakeRunStore()
    seen_when_called = []
    handler = ScriptedHandler(
        RetryLater(reason="503"),
        Ok(),
        on_call=lambda n: seen_when_called.append(store.saves[-1]),
    )
    runner, store, _, run = runner_with([handler], store=store)

    await runner.run(run.id)

    assert [(r.status, r.attempts) for r in seen_when_called] == [("running", 1), ("running", 2)]
    assert [(r.status, r.attempts) for r in store.saves] == [
        ("running", 0),
        ("running", 1),
        ("running", 2),
        ("succeeded", 2),
    ]


@pytest.mark.anyio
async def test_T_3_22_a_resumed_running_run_starts_its_next_attempt_with_no_wait():
    handler = ScriptedHandler(Ok())
    resumed = dataclasses.replace(new_run("event-1", "request-1"), status="running", attempts=1)
    runner, store, sleep, run = runner_with([handler], run=resumed)

    await runner.run(run.id)

    assert store.get(run.id).status == "succeeded"
    assert store.get(run.id).attempts == 2
    assert sleep.waits == []
    assert len(handler.calls) == 1


@pytest.mark.anyio
async def test_T_3_23_a_resumed_run_with_3_attempts_fails_without_calling_a_handler():
    handler = ScriptedHandler(Ok())
    resumed = dataclasses.replace(new_run("event-1", "request-1"), status="running", attempts=3)
    runner, store, sleep, run = runner_with([handler], run=resumed)

    await runner.run(run.id)

    assert store.get(run.id).status == "failed"
    assert store.get(run.id).attempts == 3
    assert handler.calls == []
    assert sleep.waits == []


@pytest.mark.anyio
async def test_T_3_24_a_resumed_pending_run_becomes_running_and_makes_attempt_1():
    handler = ScriptedHandler(Ok())
    runner, store, sleep, run = runner_with([handler])

    await runner.run(run.id)

    assert [(r.status, r.attempts) for r in store.saves][:2] == [("running", 0), ("running", 1)]
    assert store.get(run.id).status == "succeeded"
    assert store.get(run.id).attempts == 1


class ExplodingHandler:
    def applies(self, event: object) -> bool:
        return True

    async def handle(self, event: object) -> object:
        raise RuntimeError("secret-detail")


@pytest.mark.anyio
async def test_T_3_134_an_unexpected_exception_fails_the_run_and_logs_only_the_error_name(caplog):
    logger = logging.getLogger("workflow.test_T_3_134")
    store, sleep = FakeRunStore(), FakeSleep()
    run = new_run(event_id="event-1", request_id="request-1")
    store.add(run, EVENT)
    runner = Runner(store, [ExplodingHandler()], sleep, logger)

    with caplog.at_level(logging.DEBUG, logger=logger.name):
        await runner.run(run.id)

    assert (store.get(run.id).status, store.get(run.id).attempts) == ("failed", 1)
    assert sleep.waits == []
    [record] = [r for r in caplog.records if r.name == logger.name]
    assert record.getMessage() == f"Run {run.id} failed after 1 attempts: RuntimeError"
    assert record.exc_info is None
    assert "secret-detail" not in caplog.text
