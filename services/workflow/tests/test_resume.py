import asyncio
import dataclasses
import json

import anyio
import pytest
from fastapi.testclient import TestClient

from fakes import RecordingScheduler
from support import make_config
from workflow.domain.run import new_run
from workflow.repositories.run_store import SqliteRunStore
from workflow.routes.create_app import create_app
from workflow.services.runner import TaskScheduler


def store_with_runs(path, statuses):
    store = SqliteRunStore(path)
    runs = [
        dataclasses.replace(new_run(f"event-{i}", "request-1"), status=status)
        for i, status in enumerate(statuses)
    ]
    for run in runs:
        store.insert_if_new(run, json.dumps({"id": run.event_id}))
    store.close()
    return runs


def test_T_3_21_startup_schedules_every_unfinished_run_and_no_finished_one(tmp_path):
    path = tmp_path / "runs.sqlite3"
    runs = store_with_runs(path, ["pending", "succeeded", "running", "failed"])
    scheduler = RecordingScheduler()

    with TestClient(create_app(make_config(), db_path=path, scheduler=scheduler)):
        assert scheduler.scheduled == [runs[0].id, runs[2].id]


def test_T_3_122_shutdown_cancels_the_scheduled_tasks(tmp_path):
    scheduler = RecordingScheduler()

    with TestClient(create_app(make_config(), db_path=tmp_path / "runs.sqlite3", scheduler=scheduler)):
        assert scheduler.cancelled is False

    assert scheduler.cancelled is True


def test_T_3_123_the_database_folder_is_created_when_missing(tmp_path):
    path = tmp_path / "data" / "runs.sqlite3"

    create_app(make_config(), db_path=path)

    assert path.parent.is_dir()


class SignallingRunner:
    def __init__(self) -> None:
        self.ran: list[str] = []
        self.ran_signal = asyncio.Event()
        self.started = asyncio.Event()
        self.cancelled = False

    async def run(self, run_id: str) -> None:
        self.ran.append(run_id)
        self.ran_signal.set()

    async def block_until_cancelled(self, run_id: str) -> None:
        self.started.set()
        try:
            await asyncio.Event().wait()
        except asyncio.CancelledError:
            self.cancelled = True
            raise


class SignallingLogger:
    def __init__(self) -> None:
        self.messages: list[str] = []
        self.logged = asyncio.Event()

    def error(self, message: str, *args, **kwargs) -> None:
        self.messages.append(message % args)
        self.logged.set()


@pytest.mark.anyio
async def test_T_3_124_the_task_scheduler_runs_a_scheduled_run():
    runner = SignallingRunner()
    scheduler = TaskScheduler(runner, SignallingLogger())

    scheduler.schedule("run-1")
    with anyio.fail_after(5):
        await runner.ran_signal.wait()

    assert runner.ran == ["run-1"]
    await scheduler.cancel_all()


@pytest.mark.anyio
async def test_T_3_125_the_task_scheduler_cancels_running_tasks():
    runner = SignallingRunner()
    runner.run = runner.block_until_cancelled
    scheduler = TaskScheduler(runner, SignallingLogger())

    scheduler.schedule("run-1")
    with anyio.fail_after(5):
        await runner.started.wait()
        await scheduler.cancel_all()

    assert runner.cancelled is True


@pytest.mark.anyio
async def test_T_3_126_the_task_scheduler_logs_an_unexpected_error_without_raising_it():
    class FailingRunner:
        async def run(self, run_id: str) -> None:
            raise RuntimeError("boom")

    logger = SignallingLogger()
    scheduler = TaskScheduler(FailingRunner(), logger)

    scheduler.schedule("run-1")
    with anyio.fail_after(5):
        await logger.logged.wait()

    assert logger.messages == ["Run run-1 stopped with an unexpected error."]
    await scheduler.cancel_all()
