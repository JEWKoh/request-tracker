import asyncio
import logging
from collections.abc import AsyncIterator, Awaitable, Callable
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Protocol

from fastapi import FastAPI, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from pydantic import ValidationError

from workflow.config.load_config import Config
from workflow.domain.event import CreatedEvent
from workflow.domain.run import Run, new_run
from workflow.repositories.run_store import SqliteRunStore
from workflow.routes.auth import is_authorized
from workflow.routes.errors import add_error_handlers, invalid_request, unauthorized
from workflow.routes.preflight_error import PreflightErrorMiddleware
from workflow.routes.read_body import read_body
from workflow.routes.security_headers import SecurityHeadersMiddleware
from workflow.services.handlers import HighPriorityHandler
from workflow.services.history_client import HistoryClient, HttpHistoryClient
from workflow.services.runner import Runner, TaskScheduler

# services/workflow/data/runs.sqlite3, found from this file and not from the working directory.
DEFAULT_DB_PATH = Path(__file__).resolve().parents[3] / "data" / "runs.sqlite3"


class Scheduler(Protocol):
    def schedule(self, run_id: str) -> None: ...

    async def cancel_all(self) -> None: ...


def create_app(
    config: Config,
    *,
    db_path: Path = DEFAULT_DB_PATH,
    history_client: HistoryClient | None = None,
    sleep: Callable[[float], Awaitable[None]] = asyncio.sleep,
    scheduler: Scheduler | None = None,
    logger: logging.Logger | None = None,
) -> FastAPI:
    logger = logger or logging.getLogger("workflow")
    db_path.parent.mkdir(parents=True, exist_ok=True)
    store = SqliteRunStore(db_path)
    # The app closes only the HTTP client it creates itself.
    own_client: HttpHistoryClient | None = None
    if history_client is None:
        own_client = history_client = HttpHistoryClient(config.history_url, config.workflow_to_history_token)
    handlers = [HighPriorityHandler(history_client)]
    scheduler = scheduler or TaskScheduler(Runner(store, handlers, sleep, logger), logger)

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        # Every unfinished run continues after a restart.
        for run in store.unfinished():
            scheduler.schedule(run.id)
        yield
        await scheduler.cancel_all()
        if own_client is not None:
            await own_client.aclose()
        store.close()

    # No generated docs pages are exposed.
    app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None, lifespan=lifespan)
    # The last middleware added is the outermost: security headers, then the preflight error rewrite,
    # then CORS. CORS allows GET from WEB_ORIGIN only, with no credentials and no request headers.
    app.add_middleware(
        CORSMiddleware,
        allow_origins=[config.web_origin],
        allow_methods=["GET"],
        allow_headers=[],
        allow_credentials=False,
    )
    app.add_middleware(PreflightErrorMiddleware)
    app.add_middleware(SecurityHeadersMiddleware)
    add_error_handlers(app)

    @app.get("/health")
    async def health() -> dict[str, str]:
        return {"status": "ok"}

    @app.get("/runs")
    async def list_runs() -> list[dict[str, str | int]]:
        # Read only and with no token. Every run, in creation order, with the five Run fields only.
        return [run_json(run) for run in store.list_all()]

    @app.post("/events")
    async def receive_event(request: Request) -> Response:
        # The order is fixed: token (401), body size (413), then the body itself (400).
        if not is_authorized(request.headers.get("authorization"), config.history_to_workflow_token):
            raise unauthorized()
        body = await read_body(request)
        event = parse_created_event(request.headers.get("content-type"), body)
        run = new_run(event_id=str(event.id), request_id=str(event.requestId))
        # A repeated event id gets 202 again and no second run, so the sender stops retrying it.
        if store.insert_if_new(run, event.model_dump_json()):
            scheduler.schedule(run.id)
        return Response(status_code=202)

    return app


def run_json(run: Run) -> dict[str, str | int]:
    return {
        "id": run.id,
        "eventId": run.event_id,
        "requestId": run.request_id,
        "status": run.status,
        "attempts": run.attempts,
    }


def parse_created_event(content_type: str | None, body: bytes) -> CreatedEvent:
    media_type = (content_type or "").split(";")[0].strip().lower()
    if media_type != "application/json":
        raise invalid_request()
    try:
        return CreatedEvent.model_validate_json(body)
    except ValidationError:
        raise invalid_request() from None
