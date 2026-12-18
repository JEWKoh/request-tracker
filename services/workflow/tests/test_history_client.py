import json
import secrets
import uuid

import httpx
import pytest

from workflow.services.history_client import HttpHistoryClient

HISTORY_URL = "http://127.0.0.1:3001"


class Recorder:
    """A MockTransport handler that records each request and returns the given response."""

    def __init__(self, response: httpx.Response) -> None:
        self.requests: list[httpx.Request] = []
        self._response = response

    def __call__(self, request: httpx.Request) -> httpx.Response:
        self.requests.append(request)
        return self._response


@pytest.mark.anyio
async def test_T_3_46_assign_on_call_sends_one_patch_with_the_token_body_and_a_5_second_timeout():
    token = secrets.token_hex(32)
    request_id = uuid.uuid4()
    recorder = Recorder(httpx.Response(200, json={"ok": True}, headers={"Retry-After": "3"}))
    client = HttpHistoryClient(HISTORY_URL, token, transport=httpx.MockTransport(recorder))

    answer = await client.assign_on_call(request_id)
    await client.aclose()

    [request] = recorder.requests
    assert request.method == "PATCH"
    assert str(request.url) == f"{HISTORY_URL}/requests/{request_id}"
    assert request.headers["authorization"] == f"Bearer {token}"
    assert request.headers["content-type"] == "application/json"
    assert json.loads(request.content) == {"changes": {"assignee": "on-call"}}
    assert request.extensions["timeout"] == {"connect": 5.0, "read": 5.0, "write": 5.0, "pool": 5.0}
    assert (answer.status, answer.retry_after, json.loads(answer.body)) == (200, "3", {"ok": True})


@pytest.mark.anyio
async def test_T_3_47_a_redirect_to_another_host_is_returned_and_not_followed():
    recorder = Recorder(httpx.Response(302, headers={"Location": "http://elsewhere.example/steal"}))
    client = HttpHistoryClient(HISTORY_URL, secrets.token_hex(32), transport=httpx.MockTransport(recorder))

    answer = await client.assign_on_call(uuid.uuid4())
    await client.aclose()

    assert len(recorder.requests) == 1
    assert recorder.requests[0].url.host == "127.0.0.1"
    assert answer.status == 302


@pytest.mark.anyio
async def test_T_3_46_a_network_error_is_raised_so_classify_can_retry_it():
    def refuse(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("refused", request=request)

    client = HttpHistoryClient(HISTORY_URL, secrets.token_hex(32), transport=httpx.MockTransport(refuse))

    with pytest.raises(httpx.ConnectError):
        await client.assign_on_call(uuid.uuid4())
    await client.aclose()
