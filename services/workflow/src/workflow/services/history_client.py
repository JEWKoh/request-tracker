from typing import Protocol
from uuid import UUID

import httpx

from workflow.domain.retry import HistoryAnswer

TIMEOUT_SECONDS = 5.0


class HistoryClient(Protocol):
    async def assign_on_call(self, request_id: UUID) -> HistoryAnswer: ...


class HttpHistoryClient:
    """Calls history at HISTORY_URL with the workflow token. Redirects are never followed, so the token
    cannot be carried to another address. A network error or timeout is raised as httpx.TransportError."""

    def __init__(self, base_url: str, token: str, *, transport: httpx.AsyncBaseTransport | None = None) -> None:
        self._token = token
        self._client = httpx.AsyncClient(
            base_url=base_url, timeout=TIMEOUT_SECONDS, follow_redirects=False, transport=transport
        )

    async def assign_on_call(self, request_id: UUID) -> HistoryAnswer:
        # request_id is a validated UUID, so it cannot change the path.
        response = await self._client.patch(
            f"/requests/{request_id}",
            headers={"Authorization": f"Bearer {self._token}"},
            json={"changes": {"assignee": "on-call"}},
        )
        return HistoryAnswer(
            status=response.status_code,
            retry_after=response.headers.get("retry-after"),
            body=response.content,
        )

    async def aclose(self) -> None:
        await self._client.aclose()
