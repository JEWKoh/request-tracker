from fastapi import FastAPI

from workflow.config.load_config import Config
from workflow.routes.errors import add_error_handlers
from workflow.routes.security_headers import SecurityHeadersMiddleware


def create_app(config: Config) -> FastAPI:
    # No generated docs pages are exposed.
    app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
    app.add_middleware(SecurityHeadersMiddleware)
    add_error_handlers(app)

    @app.get("/health")
    async def health() -> dict[str, str]:
        return {"status": "ok"}

    return app
