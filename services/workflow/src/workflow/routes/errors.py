import logging

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse

from workflow.routes.security_headers import SECURITY_HEADERS

logger = logging.getLogger("workflow")


def api_error(status: int, code: str, message: str) -> JSONResponse:
    return JSONResponse(
        status_code=status,
        content={"error": {"code": code, "message": message}},
        headers=SECURITY_HEADERS,
    )


async def not_found(request: Request, exc: Exception) -> JSONResponse:
    # The message never repeats the requested path.
    return api_error(404, "not_found", "Not found.")


async def internal_error(request: Request, exc: Exception) -> JSONResponse:
    # The real error is logged here only. The body is generic. Headers and bodies are never logged.
    logger.error("Unexpected error while handling a request.", exc_info=exc)
    return api_error(500, "internal_error", "Something went wrong.")


def add_error_handlers(app: FastAPI) -> None:
    app.add_exception_handler(404, not_found)
    app.add_exception_handler(Exception, internal_error)
