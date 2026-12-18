from starlette.datastructures import Headers
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from workflow.routes.errors import api_error


class PreflightErrorMiddleware:
    """CORSMiddleware answers a rejected preflight with a plain-text 400. This replaces that answer with
    the ApiError 400, so every non-2xx response has the same shape. It sits outside CORSMiddleware."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http" or not is_preflight(scope):
            await self.app(scope, receive, send)
            return

        rejected = False

        async def send_api_error(message: Message) -> None:
            nonlocal rejected
            if message["type"] == "http.response.start" and message["status"] == 400:
                rejected = True
                return
            if rejected:
                # The plain-text body is dropped and the ApiError is sent in its place.
                if message["type"] == "http.response.body" and not message.get("more_body", False):
                    response = api_error(400, "invalid_request", "The request is invalid.")
                    await response(scope, receive, send)
                return
            await send(message)

        await self.app(scope, receive, send_api_error)


def is_preflight(scope: Scope) -> bool:
    headers = Headers(scope=scope)
    return (
        scope["method"] == "OPTIONS"
        and "origin" in headers
        and "access-control-request-method" in headers
    )
