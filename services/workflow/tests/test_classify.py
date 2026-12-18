import json
import uuid

import httpx
import pytest

from support import assigned_event
from workflow.domain.retry import Failed, HistoryAnswer, NothingToDo, Ok, RetryLater, classify

REQUEST_ID = uuid.uuid4()


def answer(status: int, body: bytes = b"", retry_after: str | None = None) -> HistoryAnswer:
    return HistoryAnswer(status=status, retry_after=retry_after, body=body)


def assigned_body(**overrides) -> bytes:
    return json.dumps(assigned_event(str(REQUEST_ID), **overrides)).encode()


def test_T_3_48_a_200_with_a_valid_assigned_event_is_ok():
    assert classify(answer(200, assigned_body()), REQUEST_ID) == Ok()


@pytest.mark.parametrize(
    "body",
    [
        b"{not json",
        b"",
        b"[]",
        assigned_body(requestId=str(uuid.uuid4())),
        assigned_body(actor="Alice"),
        assigned_body(changes={"assignee": "Bob"}),
        assigned_body(changes={"assignee": "on-call", "status": "done"}),
        assigned_body(changes={}),
        assigned_body(type="request.created"),
        assigned_body(undoes=str(uuid.uuid4())),
        assigned_body(extra=True),
        assigned_body(seq=0),
        assigned_body(at="2025-01-01T10:00:01"),
    ],
    ids=[
        "invalid-json",
        "empty",
        "not-an-object",
        "another-request-id",
        "actor-alice",
        "assignee-bob",
        "other-changes",
        "empty-changes",
        "wrong-type",
        "undoes",
        "unknown-field",
        "seq-0",
        "time-without-zone",
    ],
)
def test_T_3_49_a_200_with_any_other_body_fails(body):
    outcome = classify(answer(200, body), REQUEST_ID)

    assert isinstance(outcome, Failed)
    assert outcome.reason == "history returned an invalid response"


def test_T_3_50_a_409_is_nothing_to_do():
    assert classify(answer(409), REQUEST_ID) == NothingToDo()


@pytest.mark.parametrize(
    "result",
    [answer(500), answer(503), httpx.ConnectError("refused"), httpx.ReadTimeout("slow")],
    ids=["500", "503", "connect-error", "read-timeout"],
)
def test_T_3_51_a_5xx_or_a_network_error_is_retried_with_the_normal_backoff(result):
    outcome = classify(result, REQUEST_ID)

    assert isinstance(outcome, RetryLater)
    assert outcome.retry_after is None


@pytest.mark.parametrize(
    ("retry_after", "expected"),
    [
        ("4", 4),
        (" 4 ", 4),
        ("Wed, 21 Oct 2025 07:28:00 GMT", None),
        ("-1", None),
        (None, None),
        ("4.5", None),
        ("", None),
        ("\u0664", None),
    ],
    ids=["seconds", "seconds-with-spaces", "http-date", "negative", "missing", "decimal", "empty", "non-ascii-digit"],
)
def test_T_3_52_a_429_is_retried_with_retry_after_only_when_it_is_whole_seconds(retry_after, expected):
    outcome = classify(answer(429, retry_after=retry_after), REQUEST_ID)

    assert isinstance(outcome, RetryLater)
    assert outcome.retry_after == expected


@pytest.mark.parametrize("status", [400, 401, 403, 404, 301, 302, 204])
def test_T_3_53_any_other_status_fails_at_once(status):
    outcome = classify(answer(status), REQUEST_ID)

    assert isinstance(outcome, Failed)
    assert outcome.reason == str(status)
