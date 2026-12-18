import asyncio
import logging
from collections.abc import AsyncIterator, Awaitable, Callable
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Protocol

from fastapi import FastAPI

from workflow.config.load_config import Config
from workflow.repositories.run_store import SqliteRunStore
from workflow.routes.errors import add_error_handlers
from workflow.routes.security_headers import SecurityHeadersMiddleware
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
    sleep: Callable[[float], Awaitable[None]] = asyncio.sleep,
    scheduler: Scheduler | None = None,
    logger: logging.Logger | None = None,
) -> FastAPI:
    logger = logger or logging.getLogger("workflow")
    db_path.parent.mkdir(parents=True, exist_ok=True)
    store = SqliteRunStore(db_path)
    scheduler = scheduler or TaskScheduler(Runner(store, [], sleep, logger), logger)

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        # Every unfinished run continues after a restart.
        for run in store.unfinished():
            scheduler.schedule(run.id)
        yield
        await scheduler.cancel_all()
        store.close()

    # No generated docs pages are exposed.
    app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None, lifespan=lifespan)
    app.add_middleware(SecurityHeadersMiddleware)
    add_error_handlers(app)

    @app.get("/health")
    async def health() -> dict[str, str]:
        return {"status": "ok"}

    return app
