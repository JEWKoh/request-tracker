import json
import logging
import secrets
from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient

from fakes import RecordingScheduler
from support import created_event, created_model, make_config
from workflow.repositories.run_store import SqliteRunStore
from workflow.routes.create_app import create_app

LIMIT = 10 * 1024


class Harness:
    def __init__(self, tmp_path, **client_options) -> None:
        self.config = make_config()
        self.db_path = tmp_path / "runs.sqlite3"
        self.scheduler = RecordingScheduler()
        self.app = create_app(self.config, db_path=self.db_path, scheduler=self.scheduler)
        self.client = TestClient(self.app, **client_options)
        self.token = self.config.history_to_workflow_token

    def post(self, event=None, *, token="default", **kwargs):
        if token == "default":
            token = self.token
        headers = kwargs.pop("headers", {})
        if token is not None:
            headers = {"Authorization": f"Bearer {token}", **headers}
        if event is not None:
            kwargs["json"] = event
        return self.client.post("/events", headers=headers, **kwargs)

    def runs(self):
        store = SqliteRunStore(self.db_path)
        try:
            return store.list_all()
        finally:
            store.close()

    def stored_event(self, run_id):
        store = SqliteRunStore(self.db_path)
        try:
            return store.event_for(run_id)
        finally:
            store.close()


@pytest.fixture
def harness(tmp_path):
    return Harness(tmp_path)


def padded(event: dict, size: int) -> bytes:
    """A valid JSON body of exactly `size` bytes, made with trailing spaces."""
    body = json.dumps(event).encode()
    return body + b" " * (size - len(body))


def in_chunks(body: bytes) -> Iterator[bytes]:
    """A body sent without Content-Length."""
    yield body


def assert_api_error(response, status, code):
    assert response.status_code == status
    body = response.json()
    assert set(body) == {"error"}
    assert body["error"]["code"] == code
    assert set(body["error"]) == {"code", "message"}


def test_T_3_25_a_valid_event_with_the_token_creates_one_pending_run_and_schedules_it(harness):
    event = created_event()

    response = harness.post(event)

    assert response.status_code == 202
    assert response.content == b""
    [run] = harness.runs()
    assert (run.status, run.attempts) == ("pending", 0)
    assert run.event_id == event["id"]
    assert run.request_id == event["requestId"]
    assert harness.scheduler.scheduled == [run.id]
    assert str(harness.stored_event(run.id).id) == event["id"]


def test_T_3_26_a_repeated_event_gets_202_and_keeps_the_first_run_and_event(harness):
    event = created_event()
    changed = {**event, "changes": {**event["changes"], "title": "A different title"}}

    responses = [harness.post(event), harness.post(event), harness.post(changed)]

    assert [r.status_code for r in responses] == [202, 202, 202]
    [run] = harness.runs()
    assert harness.scheduler.scheduled == [run.id]
    assert harness.stored_event(run.id).changes.title == "Printer is down"


def test_T_3_27_no_authorization_header_gets_401_and_creates_no_run(harness):
    response = harness.post(created_event(), token=None)

    assert_api_error(response, 401, "unauthorized")
    assert harness.runs() == []


def test_T_3_28_a_wrong_token_gets_401_whether_or_not_it_has_the_right_length(harness):
    same_length = secrets.token_hex(32)
    assert len(same_length) == len(harness.token)

    for token in [same_length, "short", harness.token + "x", harness.token[:-1]]:
        assert_api_error(harness.post(created_event(), token=token), 401, "unauthorized")

    assert harness.runs() == []


def test_T_3_29_another_links_token_gets_401(harness):
    for token in [harness.config.workflow_to_history_token, secrets.token_hex(32)]:
        assert_api_error(harness.post(created_event(), token=token), 401, "unauthorized")

    assert harness.runs() == []


@pytest.mark.parametrize(
    "header",
    ["Basic {token}", "Bearer", "Bearer ", "{token}", "Bearer  {token}"],
    ids=["basic", "no-token", "empty-token", "no-scheme", "two-spaces"],
)
def test_T_3_30_a_malformed_authorization_header_gets_401(harness, header):
    response = harness.post(created_event(), token=None, headers={"Authorization": header.format(token=harness.token)})

    assert_api_error(response, 401, "unauthorized")
    assert harness.runs() == []


# Each scheme, with its space, is as long as "Bearer ", so a check that skips the scheme test and cuts off
# seven characters would read the right token from these headers.
@pytest.mark.parametrize("header", ["Digest {token}", "Basic  {token}", "bearer {token}"])
def test_T_3_135_the_right_token_with_another_scheme_of_the_same_length_gets_401(harness, header):
    response = harness.post(created_event(), token=None, headers={"Authorization": header.format(token=harness.token)})

    assert_api_error(response, 401, "unauthorized")
    assert harness.runs() == []


def test_T_3_31_a_missing_token_gets_401_even_with_a_malformed_or_oversized_body(harness):
    malformed = harness.post(token=None, content=b"{not json", headers={"Content-Type": "application/json"})
    oversized = harness.post(token=None, content=b"x" * (LIMIT + 1024), headers={"Content-Type": "application/json"})

    assert_api_error(malformed, 401, "unauthorized")
    assert_api_error(oversized, 401, "unauthorized")


def test_T_3_32_a_body_over_10_kb_gets_413_with_and_without_content_length(harness):
    body = padded(created_event(), LIMIT + 1024)
    headers = {"Content-Type": "application/json"}

    with_length = harness.post(content=body, headers=headers)
    without_length = harness.post(content=in_chunks(body), headers=headers)

    assert_api_error(with_length, 413, "payload_too_large")
    assert_api_error(without_length, 413, "payload_too_large")
    assert harness.runs() == []


def test_T_3_32_a_body_of_exactly_10_kb_is_accepted_and_one_byte_more_is_not(harness):
    headers = {"Content-Type": "application/json"}

    exact = harness.post(content=padded(created_event(), LIMIT), headers=headers)
    one_over = harness.post(content=in_chunks(padded(created_event(), LIMIT + 1)), headers=headers)

    assert exact.status_code == 202
    assert_api_error(one_over, 413, "payload_too_large")


def test_T_3_33_an_oversized_malformed_body_gets_413_and_not_400(harness):
    response = harness.post(content=b"{" * (LIMIT + 1024), headers={"Content-Type": "application/json"})

    assert_api_error(response, 413, "payload_too_large")


def test_T_3_34_malformed_json_or_a_non_json_content_type_gets_400(harness):
    event = json.dumps(created_event()).encode()
    cases = [
        (b"{not json", {"Content-Type": "application/json"}),
        (event, {"Content-Type": "text/plain"}),
        (event, {}),
    ]

    for content, headers in cases:
        assert_api_error(harness.post(content=content, headers=headers), 400, "invalid_request")

    assert harness.runs() == []


def test_T_3_34_a_json_content_type_with_a_charset_is_accepted(harness):
    response = harness.post(
        content=json.dumps(created_event()).encode(),
        headers={"Content-Type": "application/json; charset=utf-8"},
    )

    assert response.status_code == 202


def with_changes(**changes):
    event = created_event()
    event["changes"] = {**event["changes"], **changes}
    return event


def without_change(field):
    event = created_event()
    del event["changes"][field]
    return event


INVALID_EVENTS = {
    "unknown field": created_event(extra="x"),
    "wrong type": created_event(seq="1"),
    "request.updated": created_event(type="request.updated"),
    "undoes present": created_event(undoes=created_event()["id"]),
    "missing assignee": without_change("assignee"),
    "missing changes": {k: v for k, v in created_event().items() if k != "changes"},
    "empty title": with_changes(title=""),
    "title over 200 characters": with_changes(title="a" * 201),
    "empty assignee": with_changes(assignee=""),
    "assignee over 50 characters": with_changes(assignee="a" * 51),
    "non-string title": with_changes(title=5),
    "unknown priority": with_changes(priority="urgent"),
    "unknown field in changes": with_changes(extra="x"),
    "seq 0": created_event(seq=0),
    "non-uuid id": created_event(id="not-a-uuid"),
    "non-uuid request id": created_event(requestId="../../etc"),
    "unknown actor": created_event(actor="Mallory"),
    "time without a zone": created_event(at="2025-01-01T10:00:00"),
    "not a time": created_event(at="yesterday"),
    "json array": [],
    "json null": None,
}


@pytest.mark.parametrize("event", INVALID_EVENTS.values(), ids=INVALID_EVENTS.keys())
def test_T_3_35_an_invalid_event_gets_400_and_creates_no_run(harness, event):
    response = harness.client.post(
        "/events", content=json.dumps(event), headers={"Authorization": f"Bearer {harness.token}", "Content-Type": "application/json"}
    )

    assert_api_error(response, 400, "invalid_request")
    assert harness.runs() == []


def test_T_3_35_a_fastapi_validation_error_is_400_and_never_422(harness):
    @harness.app.get("/needs-a-number")
    async def needs_a_number(n: int) -> dict[str, int]:
        return {"n": n}

    response = harness.client.get("/needs-a-number", params={"n": "abc"})

    assert_api_error(response, 400, "invalid_request")


@pytest.mark.parametrize(
    ("method", "path"),
    [
        ("GET", "/nope"),
        ("GET", "/events"),
        ("DELETE", "/runs"),
        ("GET", "/docs"),
        ("GET", "/redoc"),
        ("GET", "/openapi.json"),
    ],
)
def test_T_3_36_an_unknown_route_or_method_gets_404_without_the_path(harness, method, path):
    response = harness.client.request(method, path)

    assert_api_error(response, 404, "not_found")
    assert path.strip("/") not in response.json()["error"]["message"]


def test_T_3_37_an_unexpected_error_gets_a_generic_500_and_is_logged(tmp_path, monkeypatch, caplog):
    def explode(self, run, event_json):
        raise RuntimeError("disk exploded at /secret/path")

    monkeypatch.setattr(SqliteRunStore, "insert_if_new", explode)
    harness = Harness(tmp_path, raise_server_exceptions=False)

    with caplog.at_level(logging.ERROR):
        response = harness.post(created_event())

    assert_api_error(response, 500, "internal_error")
    assert response.json()["error"]["message"] == "Something went wrong."
    assert "disk exploded" not in response.text
    assert "/secret/path" not in response.text
    assert "disk exploded" in caplog.text


def test_T_3_38_no_token_appears_in_any_log_line_or_response(tmp_path, monkeypatch, caplog):
    harness = Harness(tmp_path, raise_server_exceptions=False)
    other_token = secrets.token_hex(32)
    tokens = [harness.token, harness.config.workflow_to_history_token, other_token]
    event = created_event()
    headers = {"Content-Type": "application/json"}
    responses = []

    with caplog.at_level(logging.DEBUG):
        responses.append(harness.post(event))
        responses.append(harness.post(event))
        responses.append(harness.post(event, token=None))
        responses.append(harness.post(event, token=other_token))
        responses.append(harness.post(event, token=harness.config.workflow_to_history_token))
        responses.append(harness.post(content=b"{not json", headers=headers))
        responses.append(harness.post(content=padded(event, LIMIT + 1024), headers=headers))
        responses.append(harness.client.get("/nope"))
        monkeypatch.setattr(SqliteRunStore, "insert_if_new", lambda self, run, event_json: 1 / 0)
        responses.append(harness.post(created_event()))

    assert caplog.records
    seen = caplog.text + "".join(r.text + str(dict(r.headers)) for r in responses)
    for token in tokens:
        assert token not in seen


@pytest.mark.anyio
async def test_T_3_32_a_body_declared_over_10_kb_gets_413_without_the_body_being_read(harness):
    receive_calls = []
    sent = []

    async def receive():
        receive_calls.append(1)
        return {"type": "http.request", "body": b"x" * 1024, "more_body": True}

    async def send(message):
        sent.append(message)

    scope = {
        "type": "http",
        "asgi": {"version": "3.0"},
        "http_version": "1.1",
        "method": "POST",
        "scheme": "http",
        "path": "/events",
        "raw_path": b"/events",
        "root_path": "",
        "query_string": b"",
        "headers": [
            (b"authorization", f"Bearer {harness.token}".encode()),
            (b"content-type", b"application/json"),
            (b"content-length", str(LIMIT + 1).encode()),
        ],
        "client": ("127.0.0.1", 50000),
        "server": ("testserver", 80),
    }

    await harness.app(scope, receive, send)

    assert sent[0]["status"] == 413
    assert json.loads(sent[1]["body"])["error"]["code"] == "payload_too_large"
    assert receive_calls == []


# The same list is used in the history test T-3.127. history owns trimming, so workflow accepts any
# title or assignee that is not empty and not too long, whatever its first and last characters are.
TRICKY_CHARACTERS = {
    "U+001C": "\u001c",
    "U+001D": "\u001d",
    "U+001E": "\u001e",
    "U+001F": "\u001f",
    "U+0085": "\u0085",
    "NBSP": "\u00a0",
    "U+FEFF": "\ufeff",
}


@pytest.mark.parametrize("char", TRICKY_CHARACTERS.values(), ids=TRICKY_CHARACTERS.keys())
def test_T_3_128_a_title_or_assignee_with_a_tricky_character_at_both_ends_is_accepted(char):
    changes = {"title": f"{char}Crafted{char}", "priority": "high", "status": "open", "assignee": f"{char}Alice{char}"}

    event = created_model(changes=changes)

    assert event.changes.title == f"{char}Crafted{char}"
    assert event.changes.assignee == f"{char}Alice{char}"


def test_T_3_129_an_event_that_history_sends_for_the_title_u001c_crafted_gets_202_and_a_run(harness):
    # What history sends: its schema keeps U+001C, because JavaScript's trim() does not remove it.
    event = with_changes(title="\u001cCrafted", priority="high")

    response = harness.post(event)

    assert response.status_code == 202
    [run] = harness.runs()
    assert run.event_id == event["id"]
    assert harness.stored_event(run.id).changes.title == "\u001cCrafted"
