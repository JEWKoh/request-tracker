import json
import logging
import secrets
import uuid

import anyio
import httpx
import pytest

from fakes import FakeRunStore, FakeSleep
from support import assigned_event, created_event, created_model, make_config
from workflow.domain.retry import Failed, HistoryAnswer, RetryLater
from workflow.domain.run import new_run
from workflow.repositories.run_store import SqliteRunStore
from workflow.routes.create_app import create_app
from workflow.services.handlers import HighPriorityHandler
from workflow.services.history_client import HttpHistoryClient
from workflow.services.runner import Runner


class FakeHistoryClient:
    """Returns the given answers in order, or raises one if it is an exception. Records each request id."""

    def __init__(self, *answers) -> None:
        self._answers = list(answers)
        self.calls: list[uuid.UUID] = []

    async def assign_on_call(self, request_id: uuid.UUID) -> HistoryAnswer:
        self.calls.append(request_id)
        answer = self._answers.pop(0)
        if isinstance(answer, Exception):
            raise answer
        return answer


def ok_for(event) -> HistoryAnswer:
    body = json.dumps(assigned_event(str(event.requestId))).encode()
    return HistoryAnswer(status=200, retry_after=None, body=body)


def status(code: int) -> HistoryAnswer:
    return HistoryAnswer(status=code, retry_after=None, body=b"")


def with_priority(priority: str):
    return created_model(changes={"title": "Printer is down", "priority": priority, "status": "open", "assignee": None})


def runner_for(event, client, logger=None):
    store = FakeRunStore()
    sleep = FakeSleep()
    run = new_run(event_id=str(event.id), request_id=str(event.requestId))
    store.add(run, event)
    runner = Runner(store, [HighPriorityHandler(client)], sleep, logger or logging.getLogger("workflow"))
    return runner, store, sleep, run


@pytest.mark.parametrize(("priority", "expected"), [("high", True), ("normal", False), ("low", False)])
def test_T_3_45_the_rule_applies_only_to_high_priority(priority, expected):
    assert HighPriorityHandler(FakeHistoryClient()).applies(with_priority(priority)) is expected


@pytest.mark.anyio
async def test_T_3_51_a_network_error_from_the_client_is_retried():
    event = with_priority("high")

    outcome = await HighPriorityHandler(FakeHistoryClient(httpx.ConnectError("refused"))).handle(event)

    assert isinstance(outcome, RetryLater)
    assert outcome.retry_after is None


@pytest.mark.anyio
async def test_T_3_132_an_httpx_error_that_is_not_a_network_error_fails_without_a_retry():
    event = with_priority("high")

    outcome = await HighPriorityHandler(FakeHistoryClient(httpx.DecodingError("bad encoding"))).handle(event)

    assert outcome == Failed("DecodingError")


@pytest.mark.anyio
async def test_T_3_133_a_200_with_a_broken_content_encoding_fails_the_run_after_one_attempt(caplog):
    event = with_priority("high")
    broken = httpx.Response(200, headers={"Content-Encoding": "gzip"}, stream=httpx.ByteStream(b"this is not gzip"))
    client = HttpHistoryClient("http://127.0.0.1:3001", secrets.token_hex(32), transport=httpx.MockTransport(lambda request: broken))
    logger = logging.getLogger("workflow.test_T_3_133")
    runner, store, sleep, run = runner_for(event, client, logger)

    with caplog.at_level(logging.DEBUG, logger=logger.name):
        await runner.run(run.id)
    await client.aclose()

    assert (store.get(run.id).status, store.get(run.id).attempts) == ("failed", 1)
    assert sleep.waits == []
    assert f"Run {run.id} failed after 1 attempts: DecodingError" in caplog.text


@pytest.mark.anyio
async def test_T_3_54_a_409_from_history_succeeds_after_one_attempt():
    event = with_priority("high")
    client = FakeHistoryClient(status(409))
    runner, store, sleep, run = runner_for(event, client)

    await runner.run(run.id)

    assert (store.get(run.id).status, store.get(run.id).attempts) == ("succeeded", 1)
    assert client.calls == [event.requestId]
    assert sleep.waits == []


@pytest.mark.anyio
async def test_T_3_55_two_429s_and_then_a_200_succeed_after_three_attempts():
    event = with_priority("high")
    client = FakeHistoryClient(status(429), status(429), ok_for(event))
    runner, store, sleep, run = runner_for(event, client)

    await runner.run(run.id)

    assert (store.get(run.id).status, store.get(run.id).attempts) == ("succeeded", 3)
    assert sleep.waits == [1, 2]
    assert client.calls == [event.requestId] * 3


@pytest.mark.anyio
async def test_T_3_56_a_normal_priority_event_succeeds_with_no_call():
    event = with_priority("normal")
    client = FakeHistoryClient()
    runner, store, sleep, run = runner_for(event, client)

    await runner.run(run.id)

    assert (store.get(run.id).status, store.get(run.id).attempts) == ("succeeded", 1)
    assert client.calls == []


@pytest.mark.anyio
async def test_T_3_57_a_run_that_fails_on_401_logs_one_line_with_the_run_id_and_status_and_no_token(caplog):
    token = secrets.token_hex(32)
    event = with_priority("high")
    client = HttpHistoryClient(
        "http://127.0.0.1:3001",
        token,
        transport=httpx.MockTransport(lambda request: httpx.Response(401, text=request.headers["authorization"])),
    )
    logger = logging.getLogger("workflow.test_T_3_57")
    runner, store, _, run = runner_for(event, client, logger)

    with caplog.at_level(logging.DEBUG, logger=logger.name):
        await runner.run(run.id)
    await client.aclose()

    assert store.get(run.id).status == "failed"
    [record] = [r for r in caplog.records if r.name == logger.name]
    message = record.getMessage()
    assert message == f"Run {run.id} failed after 1 attempts: 401"
    assert token not in caplog.text


async def run_through_app(tmp_path, event: dict, client: FakeHistoryClient):
    """Post the event to a real app with a real scheduler, and wait until its run has finished."""
    config = make_config()
    db_path = tmp_path / "runs.sqlite3"
    app = create_app(config, db_path=db_path, history_client=client, sleep=FakeSleep())
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://workflow.test") as http:
        response = await http.post(
            "/events", json=event, headers={"Authorization": f"Bearer {config.history_to_workflow_token}"}
        )
    assert response.status_code == 202
    store = SqliteRunStore(db_path)
    try:
        with anyio.fail_after(5):
            while store.list_all()[0].status not in ("succeeded", "failed"):
                await anyio.sleep(0)
        return store.list_all()
    finally:
        store.close()


@pytest.mark.anyio
async def test_F_3_1_a_high_priority_event_posted_to_the_app_is_assigned_to_on_call(tmp_path):
    event = created_event()
    client = FakeHistoryClient(ok_for(created_model(**event)))

    [run] = await run_through_app(tmp_path, event, client)

    assert (run.status, run.attempts) == ("succeeded", 1)
    assert client.calls == [uuid.UUID(event["requestId"])]


@pytest.mark.anyio
async def test_F_3_2_a_normal_priority_event_posted_to_the_app_succeeds_with_no_call(tmp_path):
    event = created_event(changes={"title": "Order paper", "priority": "normal", "status": "open", "assignee": None})
    client = FakeHistoryClient()

    [run] = await run_through_app(tmp_path, event, client)

    assert (run.status, run.attempts) == ("succeeded", 1)
    assert client.calls == []


@pytest.mark.anyio
async def test_F_3_3_a_request_assigned_before_the_run_called_history_succeeds_with_no_change(tmp_path):
    client = FakeHistoryClient(status(409))

    [run] = await run_through_app(tmp_path, created_event(), client)

    assert (run.status, run.attempts) == ("succeeded", 1)
    assert len(client.calls) == 1
