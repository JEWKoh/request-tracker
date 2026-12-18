import logging

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

from workflow.routes.security_headers import SECURITY_HEADERS

logger = logging.getLogger("workflow")


class ApiException(Exception):
    """Raised by routes and helpers. The handler below turns it into an ApiError response."""

    def __init__(self, status: int, code: str, message: str) -> None:
        super().__init__(message)
        self.status = status
        self.code = code
        self.message = message


def unauthorized() -> ApiException:
    return ApiException(401, "unauthorized", "Unauthorized.")


def payload_too_large() -> ApiException:
    return ApiException(413, "payload_too_large", "The request body is too large.")


def invalid_request() -> ApiException:
    return ApiException(400, "invalid_request", "The request is invalid.")


def api_error(status: int, code: str, message: str) -> JSONResponse:
    return JSONResponse(
        status_code=status,
        content={"error": {"code": code, "message": message}},
        headers=SECURITY_HEADERS,
    )


async def handle_api_exception(request: Request, exc: Exception) -> JSONResponse:
    assert isinstance(exc, ApiException)
    return api_error(exc.status, exc.code, exc.message)


async def handle_validation_error(request: Request, exc: Exception) -> JSONResponse:
    # FastAPI would answer 422 with the details. The details are not sent.
    return api_error(400, "invalid_request", "The request is invalid.")


async def not_found(request: Request, exc: Exception) -> JSONResponse:
    # An unmatched route (404) and an unsupported method (405) look the same. The message never repeats the path.
    return api_error(404, "not_found", "Not found.")


async def internal_error(request: Request, exc: Exception) -> JSONResponse:
    # The real error is logged here only. The body is generic. Headers and bodies are never logged.
    logger.error("Unexpected error while handling a request.", exc_info=exc)
    return api_error(500, "internal_error", "Something went wrong.")


def add_error_handlers(app: FastAPI) -> None:
    app.add_exception_handler(ApiException, handle_api_exception)
    app.add_exception_handler(RequestValidationError, handle_validation_error)
    app.add_exception_handler(404, not_found)
    app.add_exception_handler(405, not_found)
    app.add_exception_handler(Exception, internal_error)
