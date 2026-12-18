import dataclasses

import pytest
from fastapi.testclient import TestClient

from fakes import RecordingScheduler
from support import created_model, make_config
from workflow.domain.run import new_run
from workflow.repositories.run_store import SqliteRunStore
from workflow.routes.create_app import create_app

OTHER_ORIGIN = "http://evil.example"


class Harness:
    def __init__(self, tmp_path) -> None:
        self.config = make_config()
        self.db_path = tmp_path / "runs.sqlite3"
        self.app = create_app(self.config, db_path=self.db_path, scheduler=RecordingScheduler())
        self.client = TestClient(self.app)

    def store_run(self, status="pending", attempts=0):
        """Stores one run, as POST /events and the runner would, and returns it."""
        event = created_model()
        run = dataclasses.replace(
            new_run(event_id=str(event.id), request_id=str(event.requestId)), status=status, attempts=attempts
        )
        store = SqliteRunStore(self.db_path)
        try:
            store.insert_if_new(run, event.model_dump_json())
        finally:
            store.close()
        return run


@pytest.fixture
def harness(tmp_path):
    return Harness(tmp_path)


def assert_api_error(response, status, code):
    assert response.status_code == status
    body = response.json()
    assert set(body) == {"error"}
    assert body["error"]["code"] == code
    assert isinstance(body["error"]["message"], str)


def test_T_3_58_get_runs_returns_every_run_in_creation_order_with_only_the_five_fields(harness):
    stored = [
        harness.store_run("succeeded", 1),
        harness.store_run("running", 2),
        harness.store_run("pending", 0),
    ]

    response = harness.client.get("/runs")

    assert response.status_code == 200
    body = response.json()
    assert [run["id"] for run in body] == [run.id for run in stored]
    assert body == [
        {
            "id": run.id,
            "eventId": run.event_id,
            "requestId": run.request_id,
            "status": run.status,
            "attempts": run.attempts,
        }
        for run in stored
    ]
    for run in body:
        assert set(run) == {"id", "eventId", "requestId", "status", "attempts"}


def test_T_3_59_get_runs_returns_an_empty_list_when_there_are_no_runs(harness):
    response = harness.client.get("/runs")

    assert response.status_code == 200
    assert response.json() == []


def test_T_3_60_a_request_from_web_origin_gets_that_origin_allowed(harness):
    harness.store_run()

    response = harness.client.get("/runs", headers={"Origin": harness.config.web_origin})

    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"] == harness.config.web_origin


def test_T_3_61_a_request_from_another_origin_gets_no_allow_origin_header_and_never_a_star(harness):
    harness.store_run()

    response = harness.client.get("/runs", headers={"Origin": OTHER_ORIGIN})

    assert response.status_code == 200
    assert "access-control-allow-origin" not in response.headers
    assert response.headers.get("access-control-allow-credentials") is None


def test_T_3_61_a_request_with_no_origin_gets_no_allow_origin_header(harness):
    response = harness.client.get("/runs")

    assert response.status_code == 200
    assert "access-control-allow-origin" not in response.headers


def test_T_3_62_a_preflight_from_another_origin_gets_a_400_api_error(harness):
    response = harness.client.options(
        "/runs", headers={"Origin": OTHER_ORIGIN, "Access-Control-Request-Method": "GET"}
    )

    assert_api_error(response, 400, "invalid_request")
    assert "access-control-allow-origin" not in response.headers
    assert response.headers["x-content-type-options"] == "nosniff"


@pytest.mark.parametrize("method", ["POST", "PATCH", "PUT", "DELETE"])
def test_T_3_62_a_preflight_from_web_origin_for_a_method_other_than_get_gets_a_400_api_error(harness, method):
    response = harness.client.options(
        "/runs",
        headers={"Origin": harness.config.web_origin, "Access-Control-Request-Method": method},
    )

    assert_api_error(response, 400, "invalid_request")


def test_T_3_62_a_preflight_from_web_origin_for_get_is_allowed_with_get_only(harness):
    response = harness.client.options(
        "/runs",
        headers={"Origin": harness.config.web_origin, "Access-Control-Request-Method": "GET"},
    )

    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"] == harness.config.web_origin
    assert response.headers["access-control-allow-methods"] == "GET"


def test_T_3_62_a_preflight_asking_for_a_header_is_rejected_because_no_headers_are_allowed(harness):
    response = harness.client.options(
        "/runs",
        headers={
            "Origin": harness.config.web_origin,
            "Access-Control-Request-Method": "GET",
            "Access-Control-Request-Headers": "authorization",
        },
    )

    assert_api_error(response, 400, "invalid_request")


def test_T_3_63_a_valid_token_gets_the_same_response_and_nothing_extra(harness):
    harness.store_run("running", 1)
    plain = harness.client.get("/runs")

    with_token = harness.client.get(
        "/runs", headers={"Authorization": f"Bearer {harness.config.history_to_workflow_token}"}
    )

    assert with_token.status_code == 200
    assert with_token.json() == plain.json()
    assert dict(with_token.headers).keys() == dict(plain.headers).keys()


@pytest.mark.parametrize("method", ["POST", "PUT", "PATCH", "DELETE"])
def test_T_3_58_runs_can_only_be_read(harness, method):
    harness.store_run()

    response = harness.client.request(method, "/runs")

    assert_api_error(response, 404, "not_found")
    assert len(harness.client.get("/runs").json()) == 1
